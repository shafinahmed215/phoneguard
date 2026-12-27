import axios from 'axios';
import { config } from '../config.js';
import { logger } from './logger.js';
import { EventSeverity } from '../models/Event.js';

interface TelegramAlertPayload {
  type: string;
  severity: EventSeverity;
  deviceId: string;
  deviceName?: string;
  mode: string;
  battery: number;
  lat?: number;
  lng?: number;
  extra?: Record<string, any>;
}

// In-memory throttling map: key = `${deviceId}:${type}` -> timestamp ms
const lastSentTimestamps = new Map<string, number>();

export async function sendTelegramAlert(payload: TelegramAlertPayload): Promise<boolean> {
  const token = config.TELEGRAM_BOT_TOKEN;
  const chatId = config.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    logger.debug('Telegram alert skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured');
    return false;
  }

  const throttleKey = `${payload.deviceId}:${payload.type}`;
  const now = Date.now();
  const lastSent = lastSentTimestamps.get(throttleKey) || 0;
  const twoMinutes = 2 * 60 * 1000;

  // Throttle check: critical events skip throttle if more than 30s has elapsed, otherwise 2 min
  if (payload.severity !== 'critical') {
    if (now - lastSent < twoMinutes) {
      logger.debug({ throttleKey }, 'Throttling non-critical Telegram alert');
      return false;
    }
  } else {
    if (now - lastSent < 30 * 1000) {
      logger.debug({ throttleKey }, 'Throttling critical Telegram alert (within 30s)');
      return false;
    }
  }

  lastSentTimestamps.set(throttleKey, now);

  const emoji =
    payload.severity === 'critical'
      ? '🚨🚨'
      : payload.severity === 'high'
      ? '⚠️'
      : 'ℹ️';

  const dateStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });

  let text = `${emoji} *PhoneGuard Alert: ${payload.type}*\n\n`;
  text += `*Device:* ${payload.deviceName || 'OnePlus 10T'} (\`${payload.deviceId}\`)\n`;
  text += `*Severity:* ${payload.severity.toUpperCase()}\n`;
  text += `*Mode:* ${payload.mode} | *Battery:* ${payload.battery}%\n`;
  text += `*Time:* ${dateStr} (Dhaka)\n`;

  if (payload.lat && payload.lng) {
    const mapsLink = `https://www.google.com/maps?q=${payload.lat},${payload.lng}`;
    text += `*Location:* [View on Map](${mapsLink}) (\`${payload.lat.toFixed(5)}, ${payload.lng.toFixed(5)}\`)\n`;
  }

  if (payload.extra && Object.keys(payload.extra).length > 0) {
    const extraStr = Object.entries(payload.extra)
      .slice(0, 4)
      .map(([k, v]) => `• ${k}: \`${v}\``)
      .join('\n');
    text += `\n*Details:*\n${extraStr}\n`;
  }

  text += `\n🔗 *Dashboard:* [Open Command Center](${config.PUBLIC_URL})`;

  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    await axios.post(url, {
      chat_id: chatId,
      text: text,
      parse_mode: 'Markdown',
      disable_web_page_preview: false
    });
    logger.info({ type: payload.type, deviceId: payload.deviceId }, 'Telegram security alert sent successfully');
    return true;
  } catch (err: any) {
    logger.error({ err: err?.response?.data || err.message }, 'Failed to deliver Telegram alert');
    return false;
  }
}
