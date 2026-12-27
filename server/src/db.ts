import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { config } from './config.js';
import { logger } from './services/logger.js';

let memoryServer: MongoMemoryServer | null = null;

export async function connectDB(): Promise<void> {
  const isDevOrTest = config.isDev || config.isTest;
  let uri = config.MONGO_URI?.trim();

  if (config.isProd) {
    if (!uri) {
      logger.fatal(
        'CRITICAL CONFIG ERROR: MONGO_URI is missing in production! Server is terminating immediately to prevent silent data loss.'
      );
      process.exit(1);
    }

    try {
      logger.info('Connecting to production MongoDB instance...');
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 8000
      });
      logger.info('Production MongoDB connection established successfully.');
      return;
    } catch (err) {
      logger.fatal(
        { err },
        'CRITICAL DB ERROR: Unable to connect to production MongoDB instance. Terminating server.'
      );
      process.exit(1);
    }
  }

  // Development or Test mode
  if (uri) {
    try {
      logger.info(`Attempting to connect to configured MongoDB (${config.NODE_ENV})...`);
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 5000
      });
      logger.info(`Connected to external MongoDB for ${config.NODE_ENV}: ${mongoose.connection.name}`);
      return;
    } catch (err: any) {
      logger.warn(`Could not connect to external MongoDB URI (${err.message}). Triggering in-memory fallback...`);
    }
  }

  // Fallback to in-memory MongoDB for dev/test
  if (isDevOrTest) {
    console.log('\n' + '='.repeat(80));
    console.log('⚠️  [PHONEGUARD DEV WARNING] IN-MEMORY MONGODB FALLBACK ACTIVE!');
    console.log('⚠️  Data will NOT persist across server restarts!');
    console.log('⚠️  To persist data, set a valid MONGO_URI in server/.env');
    console.log('='.repeat(80) + '\n');

    logger.warn('Spinning up MongoMemoryServer for zero-config local testing...');
    memoryServer = await MongoMemoryServer.create({
      instance: {
        dbName: config.isTest ? 'phoneguard_test' : 'phoneguard_dev'
      }
    });

    const memoryUri = memoryServer.getUri();
    await mongoose.connect(memoryUri);
    logger.info(`In-memory MongoDB initialized and connected successfully: ${memoryUri}`);
    return;
  }

  logger.fatal('Database initialization failed. Exiting.');
  process.exit(1);
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
  }
}
