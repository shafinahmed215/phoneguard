import admin from 'firebase-admin';
import fs from 'fs';
import { config } from '../config.js';
import { logger } from './logger.js';

let fcmInitialized = false;

function initFirebase() {
  if (fcmInitialized) return true;
  if (!config.FCM_SERVICE_ACCOUNT_JSON) {
    return false;
  }

  try {
    let serviceAccount: any;
    if (config.FCM_SERVICE_ACCOUNT_JSON.trim().startsWith('{')) {
      serviceAccount = JSON.parse(config.FCM_SERVICE_ACCOUNT_JSON);
    } else {
      serviceAccount = JSON.parse(fs.readFileSync(config.FCM_SERVICE_ACCOUNT_JSON, 'utf-8'));
    }

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
    fcmInitialized = true;
    logger.info('Firebase Admin initialized for high-priority command wake-ups');
    return true;
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Failed to initialize Firebase Admin from service account');
    return false;
  }
}

export async function sendCommandFcmWakeup(token: string, commandId: string): Promise<boolean> {
  if (!initFirebase()) {
    logger.debug({ commandId }, 'FCM not configured; phone will pick up command on next heartbeat poll');
    return false;
  }

  try {
    const message: admin.messaging.Message = {
      token,
      android: {
        priority: 'high',
        ttl: 604800 // 7 days in seconds
      },
      data: {
        type: 'cmd',
        id: commandId
      }
    };

    const response = await admin.messaging().send(message);
    logger.info({ commandId, response }, 'FCM wake-up dispatched to device');
    return true;
  } catch (err: any) {
    logger.warn({ err: err.message, commandId }, 'FCM dispatch failed (device may receive via heartbeat)');
    return false;
  }
}
