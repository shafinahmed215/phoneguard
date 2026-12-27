import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config();

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  MONGO_URI: z.string().optional().default(''),
  SESSION_SECRET: z.string().min(16).default('phoneguard-dev-secret-key-928374928374928374'),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_CHAT_ID: z.string().optional().default(''),
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional().default(''),
  MEDIA_STORAGE_TYPE: z.enum(['local', 's3']).default('local'),
  MEDIA_VAULT_PATH: z.string().default('./data/media_vault'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_BUCKET: z.string().optional().default(''),
  S3_KEY: z.string().optional().default(''),
  S3_SECRET: z.string().optional().default('')
});

const parsed = configSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Configuration validation error:', parsed.error.format());
  process.exit(1);
}

export const config = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isDev: parsed.data.NODE_ENV === 'development',
  isTest: parsed.data.NODE_ENV === 'test',
  resolvedVaultPath: path.resolve(process.cwd(), parsed.data.MEDIA_VAULT_PATH)
};
