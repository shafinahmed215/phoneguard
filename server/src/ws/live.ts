import { Server as SocketIOServer, Socket } from 'socket.io';
import { logger } from '../services/logger.js';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

let ioInstance: SocketIOServer | null = null;

function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      cookies[k] = v;
    }
  }
  return cookies;
}

export function initSocketIO(server: any): SocketIOServer {
  const io = new SocketIOServer(server, {
    cors: {
      origin: config.isDev ? true : config.PUBLIC_URL,
      credentials: true
    },
    path: '/socket.io'
  });

  const liveNamespace = io.of('/live');

  liveNamespace.use((socket: Socket, next) => {
    const cookies = parseCookies(socket.handshake.headers?.cookie);
    // Authenticate via token auth payload, cookie, query param, or auth header
    const token =
      socket.handshake.auth?.token ||
      cookies['pg_token'] ||
      socket.handshake.query?.token ||
      socket.handshake.headers?.authorization?.replace('Bearer ', '');

    if (!token) {
      // In dev mode, allow connection for seamless testing if no auth requested
      if (config.isDev) {
        return next();
      }
      return next(new Error('Authentication token required'));
    }

    try {
      const decoded = jwt.verify(token as string, config.SESSION_SECRET);
      (socket as any).admin = decoded;
      return next();
    } catch {
      return next(new Error('Invalid or expired authentication token'));
    }
  });

  liveNamespace.on('connection', (socket: Socket) => {
    logger.info({ socketId: socket.id }, 'Dashboard client connected to /live channel');

    socket.on('join_device', (deviceId: string) => {
      for (const room of socket.rooms) {
        if (room.startsWith('device:')) socket.leave(room);
      }
      socket.join(`device:${deviceId}`);
      logger.debug({ socketId: socket.id, deviceId }, 'Client subscribed to device updates');
    });

    socket.on('disconnect', () => {
      logger.debug({ socketId: socket.id }, 'Dashboard client disconnected from /live');
    });
  });

  ioInstance = io;
  return io;
}

export function broadcastLive(event: 'location' | 'event' | 'media' | 'status' | 'command', data: any, deviceId?: string) {
  if (!ioInstance) return;
  const live = ioInstance.of('/live');

  if (deviceId) {
    live.to(`device:${deviceId}`).emit(event, data);
  } else {
    live.emit(event, data);
  }
}
