import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { config } from './config.js';
import { authRouter } from './routes/auth.js';
import { pairRouter, deviceRouter } from './routes/device.js';
import { dashboardRouter } from './routes/dashboard.js';
import { logger } from './services/logger.js';

export const app = express();

// Security headers
app.use(
  helmet({
    contentSecurityPolicy: false // Allows dashboard Leaflet tile loading and CDN assets
  })
);

// CORS configuration
app.use(
  cors({
    origin: config.isDev ? true : config.PUBLIC_URL,
    credentials: true
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Rate Limiting (scoped strictly per TRD 6.5: login 5/15m in prod, device 120/min)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.isDev ? 100 : 15,
  message: { error: 'Too many authentication attempts, please try again in 15 minutes' }
});

const deviceLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: config.isDev ? 1000 : 120,
  message: { error: 'Rate limit exceeded on device telemetry endpoints' }
});

// Mount Routes
app.use('/v1/auth/login', authLimiter);
app.use('/v1/auth/register', authLimiter);
app.use('/v1/auth/passkey/login-options', authLimiter);
app.use('/v1/auth/passkey/login-verify', authLimiter);
app.use('/v1', authRouter);
app.use('/v1', deviceLimiter, pairRouter);
app.use('/v1/device', deviceLimiter, deviceRouter);
app.use('/v1', dashboardRouter);

// Health check endpoint
app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'ok',
    app: 'PhoneGuard Security Server',
    env: config.NODE_ENV,
    time: new Date().toISOString()
  });
});

// Return explicit JSON 404 for unknown API routes before SPA fallback
app.use('/v1/*', (req: Request, res: Response) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Serve compiled web dashboard if built (works from either repo root or server/ cwd)
const candidateWebPaths = [
  path.resolve(process.cwd(), 'web/dist'),
  path.resolve(process.cwd(), '../web/dist'),
  path.resolve(__dirname, '../../web/dist'),
  path.resolve(__dirname, '../web')
];
const webDistPath = candidateWebPaths.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (webDistPath) {
  app.use(express.static(webDistPath));
  app.get('*', (req: Request, res: Response) => {
    res.sendFile(path.join(webDistPath, 'index.html'));
  });
}

// Global error handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  logger.error({ err: err.message, stack: err.stack, path: req.path }, 'Unhandled Express error');
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error'
  });
});
