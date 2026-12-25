import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import { connectDB, disconnectDB, isDbConnected } from './config/db.js';
import { errorHandler } from './middleware/errorHandler.js';

// Route imports
import authRoutes from './routes/authRoutes.js';
import flightRoutes from './routes/flightRoutes.js';
import hotelRoutes from './routes/hotelRoutes.js';
import holidayRoutes from './routes/holidayRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import newsletterRoutes from './routes/newsletterRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

dotenv.config();

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10000;

export const resolveShutdownTimeout = (value) => {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_SHUTDOWN_TIMEOUT_MS;
  }
  const parsed = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SHUTDOWN_TIMEOUT_MS;
};

const app = express();
const PORT = process.env.PORT || 5000;
const SHUTDOWN_TIMEOUT_MS = resolveShutdownTimeout(process.env.SHUTDOWN_TIMEOUT_MS);

// Middleware
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health / Readiness Check Endpoint
app.get('/api/health', (req, res) => {
  const dbReady = isDbConnected();
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'OK' : 'ERROR',
    service: 'TripSphere REST API',
    database: dbReady ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});
app.get('/api/live', (req, res) => {
  res.status(200).json({
    status: 'OK',
    service: 'TripSphere REST API',
    timestamp: new Date().toISOString(),
  });
});
// Reject API traffic if the database connection is not active
app.use('/api', (req, res, next) => {
  if (!isDbConnected()) {
    return res.status(503).json({
      success: false,
      message: 'Service unavailable: Database connection is not active.',
    });
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/flights', flightRoutes);
app.use('/api/hotels', hotelRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/admin', adminRoutes);

// Centralized Error Handling
app.use(errorHandler);

const isTesting = process.env.NODE_ENV === 'test' || process.argv.some((arg) => arg.includes('test'));
let server;
let isShuttingDown = false;


const runWithTimeout = async (operation, timeoutMs, label) => {
  let timer;

  try {
    const opPromise = Promise.resolve().then(operation);
    opPromise.catch(() => { });

    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    await Promise.race([opPromise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
};

export const createShutdownHandler = ({
  getServer = () => server,
  disconnect = disconnectDB,
  exit = (code) => process.exit(code),
  timeoutMs = SHUTDOWN_TIMEOUT_MS,
  onStart = () => {
    isShuttingDown = true;
  },
} = {}) => {
  const effectiveTimeoutMs = resolveShutdownTimeout(timeoutMs);
  let activeShutdown = null;
  let exitCode = 0;

  return (signal) => {
    if (signal === 'unhandledRejection') {
      exitCode = 1;
    }

    if (activeShutdown) {
      return activeShutdown;
    }

    onStart();
    console.log(`[TripSphere Server] ${signal} received. Shutting down gracefully...`);

    activeShutdown = (async () => {
      const deadline = Date.now() + effectiveTimeoutMs;
      const activeServer = getServer();

      if (activeServer && activeServer.listening) {
        activeServer.closeIdleConnections?.();
        try {
          await runWithTimeout(
            () =>
              new Promise((resolve, reject) => {
                activeServer.close((err) => (err ? reject(err) : resolve()));
              }),
            effectiveTimeoutMs,
            'HTTP server closure'
          );
        } catch (err) {
          exitCode = 1;
          console.error(`[TripSphere Server] Error closing HTTP server (${signal}): ${err.message}`);
          activeServer.closeAllConnections?.();
        }
      }

      const remainingMs = Math.max(0, deadline - Date.now());
      const disconnectTimeoutMs = remainingMs > 0 ? remainingMs : Math.min(effectiveTimeoutMs, 2000);

      try {
        await runWithTimeout(() => disconnect(), disconnectTimeoutMs, 'MongoDB disconnection');
      } catch (err) {
        exitCode = 1;
        console.error(`[TripSphere Server] Error disconnecting MongoDB (${signal}): ${err.message}`);
      } finally {
        exit(exitCode);
      }
    })();

    return activeShutdown;
  };
};

export const startServer = async ({
  connect = connectDB,
  disconnect = disconnectDB,
  port = PORT,
  exit = (code) => process.exit(code),
  isAborted = () => isShuttingDown,
} = {}) => {
  try {
    await connect();
  } catch (error) {
    console.error(`[TripSphere Server] Failed to connect to MongoDB: ${error.message}`);
    exit(1);
    return null;
  }

  try {
    if (isAborted()) {
      await disconnect();
      return null;
    }

    const listeningServer = await new Promise((resolve, reject) => {
      const srv = app.listen(port, () => {
        srv.removeListener('error', reject);
        resolve(srv);
      });
      srv.once('error', reject);
    });

    server = listeningServer;
    const boundPort = listeningServer.address()?.port ?? port;
    console.log(`[TripSphere Server] API running on http://localhost:${boundPort}`);
    return listeningServer;
  } catch (error) {
    console.error(`[TripSphere Server] Failed to bind HTTP server: ${error.message}`);
    try {
      await disconnect();
    } catch (disconnectError) {
      console.error(
        `[TripSphere Server] Error disconnecting MongoDB after HTTP binding failure: ${disconnectError.message}`
      );
    }
    exit(1);
    return null;
  }
};

const shutdown = createShutdownHandler();

if (!isTesting) {
  startServer();

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => {
    console.error('[TripSphere Server] Unhandled Rejection:', err);
    shutdown('unhandledRejection');
  });
}

export default app;
