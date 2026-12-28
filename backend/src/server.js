import http from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { initSocket, closeSocketAdapter } from './sockets/index.js';
import { closeSubmissionQueue } from './config/queue.js';
import { logger } from './utils/logger.js';
import { seedSuperAdmin } from '../scripts/seed-super-admin.js';
import { attemptsService } from './modules/attempts/attempts.service.js';

const app = createApp();
const server = http.createServer(app);

// Initialize Socket.IO
initSocket(server);

let expirySweepInterval = null;
let isSweepingExpiredAttempts = false;

const startExpirySweeper = () => {
  if (expirySweepInterval) return;
  expirySweepInterval = setInterval(async () => {
    if (isSweepingExpiredAttempts) return;
    isSweepingExpiredAttempts = true;
    try {
      await attemptsService.sweepExpiredAttempts();
    } catch (err) {
      logger.warn('Attempt expiry sweep error:', { error: err.message });
    } finally {
      isSweepingExpiredAttempts = false;
    }
  }, 15000);
  if (expirySweepInterval.unref) {
    expirySweepInterval.unref();
  }
};

const startServer = async () => {
  try {
    // Connect Database & Cache
    await connectDB();
    connectRedis();

    // Seed Super Admin only (do not re-create deleted sample contests on restart)
    await seedSuperAdmin();

    // Start background auto-submit sweeper for expired attempts
    startExpirySweeper();

    const PORT = env.PORT || 5000;
    server.listen(PORT, () => {
      logger.info(`🚀 HACKPRO Backend API listening on port ${PORT} [${env.NODE_ENV}]`);
      logger.info(`📖 Swagger documentation available at http://localhost:${PORT}/api/docs`);
      logger.info(`🩺 Health endpoint available at http://localhost:${PORT}/api/health`);
    });
  } catch (err) {
    logger.error('Failed to start server:', { error: err.message });
    process.exit(1);
  }
};

// Graceful shutdown
let isShuttingDown = false;
const handleShutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Gracefully shutting down server...`);

  if (expirySweepInterval) {
    clearInterval(expirySweepInterval);
    expirySweepInterval = null;
  }

  const forceTimer = setTimeout(() => {
    logger.warn('Forced exit after shutdown timeout.');
    process.exit(1);
  }, 10000);
  if (forceTimer.unref) forceTimer.unref();

  server.close(async () => {
    await Promise.allSettled([
      closeSocketAdapter(),
      closeSubmissionQueue(),
      disconnectDB(),
      disconnectRedis(),
    ]);
    clearTimeout(forceTimer);
    logger.info('HTTP server, database, and cache closed cleanly.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', { error: err?.message, stack: err?.stack });
  if (env.NODE_ENV === 'production') {
    handleShutdown('UNCAUGHT_EXCEPTION');
  }
});

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app, server };
