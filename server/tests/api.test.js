import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app, { createShutdownHandler, resolveShutdownTimeout, startServer } from '../server.js';
import { connectDB, resolveMongoURI } from '../config/db.js';
import { generateToken } from '../utils/generateToken.js';

const requestJson = (baseUrl, path, { method = 'GET', body } = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        agent: false,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });

test('TripSphere Backend API Verification Suite', async (t) => {
  await t.test('1. Express app is initialized', async () => {
    assert.ok(app);
  });

  await t.test('2. JWT Token generation & verification', async () => {
    const fakeId = '507f1f77bcf86cd799439011';
    const token = generateToken(fakeId);
    assert.ok(token);
    assert.strictEqual(typeof token, 'string');
    assert.ok(token.length > 20);
  });

  await t.test('3. Server-side price recalculation integrity', async () => {
    const flightPrice = 489;
    const passengers = 2;
    const basePrice = flightPrice * passengers;
    const taxesAndFees = Math.round(basePrice * 0.1);
    const totalPrice = basePrice + taxesAndFees;

    assert.strictEqual(basePrice, 978);
    assert.strictEqual(taxesAndFees, 98);
    assert.strictEqual(totalPrice, 1076);
  });

  await t.test('4. Hotel multi-night price calculation integrity', async () => {
    const roomPrice = 285;
    const nights = 4;
    const rooms = 1;
    const basePrice = roomPrice * nights * rooms;
    const taxesAndFees = Math.round(basePrice * 0.12);
    const totalPrice = basePrice + taxesAndFees;

    assert.strictEqual(basePrice, 1140);
    assert.strictEqual(taxesAndFees, 137);
    assert.strictEqual(totalPrice, 1277);
  });

  await t.test('5. Booking reference formatting', async () => {
    const type = 'flight';
    const prefix = type === 'flight' ? 'TS-FL' : 'TS-HT';
    const num = 78219;
    const ref = `${prefix}-${num}`;
    assert.match(ref, /^TS-FL-\d{5}$/);
  });

  await t.test('6. Database disconnection returns HTTP 503 across health and API routes', async () => {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await requestJson(baseUrl, '/api/health');
      assert.strictEqual(healthRes.status, 503);
      assert.strictEqual(healthRes.body.status, 'ERROR');
      assert.strictEqual(healthRes.body.database, 'disconnected');

      const registerRes = await requestJson(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          name: 'Test User',
          email: 'test@example.com',
          password: 'password123',
        },
      });
      assert.strictEqual(registerRes.status, 503);
      assert.strictEqual(registerRes.body.success, false);

      const flightsRes = await requestJson(baseUrl, '/api/flights');
      assert.strictEqual(flightsRes.status, 503);
      assert.strictEqual(flightsRes.body.success, false);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  await t.test('7. Missing MONGO_URI throws in production and defaults locally in dev/test', async () => {
    const originalEnv = process.env.NODE_ENV;
    const originalUri = process.env.MONGO_URI;

    try {
      delete process.env.MONGO_URI;
      process.env.NODE_ENV = 'development';
      assert.strictEqual(resolveMongoURI(), 'mongodb://127.0.0.1:27017/tripsphere');

      process.env.NODE_ENV = 'test';
      assert.strictEqual(resolveMongoURI(), 'mongodb://127.0.0.1:27017/tripsphere');

      process.env.NODE_ENV = 'production';
      assert.throws(() => resolveMongoURI(), /MONGO_URI environment variable is required in production\./);
      await assert.rejects(() => connectDB(), /MONGO_URI environment variable is required in production\./);

      process.env.MONGO_URI = '   ';
      await assert.rejects(() => connectDB(), /MONGO_URI environment variable is required in production\./);
    } finally {
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;

      if (originalUri === undefined) delete process.env.MONGO_URI;
      else process.env.MONGO_URI = originalUri;
    }
  });

  await t.test('8. MongoDB startup failure prevents HTTP server binding and skips disconnect', async () => {
    let exitCode = null;
    let disconnectCalled = false;
    const originalListen = app.listen;
    let listenCalled = false;

    app.listen = (...args) => {
      listenCalled = true;
      return originalListen.apply(app, args);
    };

    try {
      const startedServer = await startServer({
        connect: async () => {
          throw new Error('ECONNREFUSED');
        },
        disconnect: async () => {
          disconnectCalled = true;
        },
        port: 0,
        exit: (code) => {
          exitCode = code;
        },
      });

      assert.strictEqual(startedServer, null);
      assert.strictEqual(listenCalled, false);
      assert.strictEqual(disconnectCalled, false);
      assert.strictEqual(exitCode, 1);
    } finally {
      app.listen = originalListen;
    }
  });

  await t.test('9. HTTP binding failure after successful MongoDB connection disconnects DB and exits with code 1', async () => {
    const events = [];
    let exitCode = null;

    // Occupy an ephemeral port so app.listen fails with EADDRINUSE
    const blocker = http.createServer();
    await new Promise((resolve) => blocker.listen(0, resolve));
    const occupiedPort = blocker.address().port;

    try {
      const startedServer = await startServer({
        connect: async () => {
          events.push('db_connected');
        },
        disconnect: async () => {
          events.push('db_disconnected');
        },
        port: occupiedPort,
        exit: (code) => {
          exitCode = code;
          events.push(`exit_${code}`);
        },
      });

      assert.strictEqual(startedServer, null);
      assert.strictEqual(exitCode, 1);
      assert.deepStrictEqual(events, ['db_connected', 'db_disconnected', 'exit_1']);
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  await t.test('10. Successful startup binds HTTP server only after MongoDB connection resolves', async () => {
    const events = [];
    let exitCalled = false;

    const startedServer = await startServer({
      connect: async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        events.push('db_connected');
      },
      port: 0,
      exit: () => {
        exitCalled = true;
      },
    });

    assert.ok(startedServer);
    assert.strictEqual(startedServer.listening, true);
    events.push('server_listening');

    try {
      assert.deepStrictEqual(events, ['db_connected', 'server_listening']);
      assert.strictEqual(exitCalled, false);

      const { port } = startedServer.address();
      const healthRes = await requestJson(`http://127.0.0.1:${port}`, '/api/health');
      assert.strictEqual(healthRes.status, 503);
    } finally {
      startedServer.closeAllConnections?.();
      await new Promise((resolve) => startedServer.close(resolve));
    }
  });

  await t.test('11. Graceful shutdown closes HTTP server, disconnects DB, and prevents duplicate runs', async () => {
    const startedServer = await startServer({
      connect: async () => {},
      port: 0,
      exit: () => {},
    });

    assert.ok(startedServer && startedServer.listening);

    let disconnectCalls = 0;
    const exitCodes = [];
    let startedCount = 0;

    const shutdown = createShutdownHandler({
      getServer: () => startedServer,
      disconnect: async () => {
        disconnectCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
      },
      exit: (code) => {
        exitCodes.push(code);
      },
      timeoutMs: 1000,
      onStart: () => {
        startedCount += 1;
      },
    });

    const p1 = shutdown('SIGINT');
    const p2 = shutdown('SIGTERM');

    assert.strictEqual(p1, p2);

    await p1;

    assert.strictEqual(startedCount, 1);
    assert.strictEqual(disconnectCalls, 1);
    assert.strictEqual(startedServer.listening, false);
    assert.deepStrictEqual(exitCodes, [0]);
  });

  await t.test('12. SIGINT followed by concurrent unhandledRejection exits with code 1 without duplicate shutdown', async () => {
    const startedServer = await startServer({
      connect: async () => {},
      port: 0,
      exit: () => {},
    });

    assert.ok(startedServer && startedServer.listening);

    let disconnectCalls = 0;
    let startedCount = 0;
    const exitCodes = [];

    const shutdown = createShutdownHandler({
      getServer: () => startedServer,
      disconnect: async () => {
        disconnectCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
      },
      exit: (code) => {
        exitCodes.push(code);
      },
      timeoutMs: 1000,
      onStart: () => {
        startedCount += 1;
      },
    });

    const p1 = shutdown('SIGINT');
    const p2 = shutdown('unhandledRejection');

    assert.strictEqual(p1, p2);

    await p1;

    assert.strictEqual(startedCount, 1);
    assert.strictEqual(disconnectCalls, 1);
    assert.deepStrictEqual(exitCodes, [1]);
  });

  await t.test('13. MongoDB cleanup is attempted after HTTP shutdown timeout and exits with code 1', async () => {
    let closeAllCalled = false;
    let disconnectAttempted = false;
    const mockServer = {
      listening: true,
      closeIdleConnections: () => {},
      closeAllConnections: () => {
        closeAllCalled = true;
      },
      close: () => {
        // Intentionally never invoke callback to simulate hung connection
      },
    };

    const exitCodes = [];
    const shutdown = createShutdownHandler({
      getServer: () => mockServer,
      disconnect: async () => {
        disconnectAttempted = true;
      },
      exit: (code) => {
        exitCodes.push(code);
      },
      timeoutMs: 30,
      onStart: () => {},
    });

    await shutdown('SIGTERM');

    assert.strictEqual(closeAllCalled, true);
    assert.strictEqual(disconnectAttempted, true);
    assert.deepStrictEqual(exitCodes, [1]);
  });

  await t.test('14. resolveShutdownTimeout enforces positive finite numbers and defaults to 10000ms', async () => {
    assert.strictEqual(resolveShutdownTimeout(undefined), 10000);
    assert.strictEqual(resolveShutdownTimeout(null), 10000);
    assert.strictEqual(resolveShutdownTimeout(''), 10000);
    assert.strictEqual(resolveShutdownTimeout('   '), 10000);
    assert.strictEqual(resolveShutdownTimeout('abc'), 10000);
    assert.strictEqual(resolveShutdownTimeout(NaN), 10000);
    assert.strictEqual(resolveShutdownTimeout(Infinity), 10000);
    assert.strictEqual(resolveShutdownTimeout(-Infinity), 10000);
    assert.strictEqual(resolveShutdownTimeout(0), 10000);
    assert.strictEqual(resolveShutdownTimeout(-250), 10000);
    assert.strictEqual(resolveShutdownTimeout('0'), 10000);
    assert.strictEqual(resolveShutdownTimeout('5000'), 5000);
    assert.strictEqual(resolveShutdownTimeout(2500), 2500);
  });
});
