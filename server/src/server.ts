import http from 'http';
import { app } from './app.js';
import { config } from './config.js';
import { connectDB, disconnectDB } from './db.js';
import { initSocketIO } from './ws/live.js';
import { initDeadmanJob } from './jobs/deadman.js';
import { initRetentionJob } from './jobs/retention.js';
import { logger } from './services/logger.js';

async function bootstrap() {
  try {
    // 1. Database connection with production guardrails
    await connectDB();

    // 2. HTTP and Socket.IO servers
    const server = http.createServer(app);
    initSocketIO(server);

    // 3. Initialize background jobs
    initDeadmanJob();
    initRetentionJob();

    // 4. Start HTTP listening
    server.listen(config.PORT, () => {
      logger.info(`=======================================================`);
      logger.info(`🛡️  PhoneGuard Security Command Server running`);
      logger.info(`📡 Port: ${config.PORT} | Environment: ${config.NODE_ENV}`);
      logger.info(`🌐 Public URL: ${config.PUBLIC_URL}`);
      logger.info(`📁 Media Vault: ${config.resolvedVaultPath}`);
      logger.info(`=======================================================`);
    });

    // Graceful shutdown handling
    const shutdown = async (signal: string) => {
      logger.info(`Received ${signal}. Shutting down PhoneGuard server gracefully...`);
      server.close(async () => {
        await disconnectDB();
        logger.info('Database disconnected. Process terminating.');
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err: any) {
    logger.fatal({ err }, 'Failed to start PhoneGuard server');
    process.exit(1);
  }
}

bootstrap();
