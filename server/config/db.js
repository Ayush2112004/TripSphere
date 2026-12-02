import mongoose from 'mongoose';

const DEFAULT_LOCAL_MONGO_URI = 'mongodb://127.0.0.1:27017/tripsphere';

mongoose.set('bufferCommands', false);

mongoose.connection.on('connected', () => {
  console.log(`[TripSphere Server] MongoDB connected (${mongoose.connection.host})`);
});

mongoose.connection.on('error', (err) => {
  console.error(`[TripSphere Server] MongoDB connection error: ${err.message}`);
});

mongoose.connection.on('disconnected', () => {
  console.warn('[TripSphere Server] MongoDB disconnected.');
});

export const resolveMongoURI = () => {
  const configuredUri = process.env.MONGO_URI?.trim();
  if (configuredUri) {
    return configuredUri;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('MONGO_URI environment variable is required in production.');
  }

  return DEFAULT_LOCAL_MONGO_URI;
};

export const connectDB = async () => {
  const mongoURI = resolveMongoURI();
  const conn = await mongoose.connect(mongoURI, {
    serverSelectionTimeoutMS: 10000,
  });
  return conn;
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

export const isDbConnected = () => mongoose.connection.readyState === 1;
