'use strict';
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const { z } = require('zod');

const bool = (d) => z.preprocess((v) => (v === undefined || v === '' ? d : String(v) === 'true'), z.boolean());
const num = (d) => z.preprocess((v) => (v === undefined || v === '' ? d : Number(v)), z.number());
const str = (d) => z.preprocess((v) => (v === undefined || v === '' ? d : v), z.string());
const optStr = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: num(5000),
  CLIENT_URL: str('http://localhost:5173'),
  ADMIN_URL: str('http://localhost:5174'),
  EXTRA_CORS_ORIGINS: str(''),
  MOBILE_APP_SCHEME: str('shopsphere'),
  PUBLIC_API_URL: str('http://localhost:5000'),

  MONGODB_URI: str('mongodb://127.0.0.1:27017/shopsphere'),
  MONGODB_POOL_SIZE: num(20),

  JWT_ACCESS_SECRET: str('dev-access-secret-change-me-please-32chars'),
  JWT_REFRESH_SECRET: str('dev-refresh-secret-change-me-please-32chars'),
  ACCESS_TOKEN_EXPIRY: str('15m'),
  REFRESH_TOKEN_EXPIRY: str('30d'),
  ENCRYPTION_KEY: str('dev-encryption-key-change-me-32-bytes!!'),

  REDIS_URL: optStr,

  STORAGE_PROVIDER: z.enum(['local', 's3', 'r2']).default('local'),
  STORAGE_BUCKET: optStr,
  STORAGE_ACCESS_KEY: optStr,
  STORAGE_SECRET_KEY: optStr,
  STORAGE_ENDPOINT: optStr,
  STORAGE_REGION: str('auto'),
  STORAGE_PUBLIC_URL: optStr,
  UPLOAD_MAX_MB: num(10),

  EMAIL_HOST: optStr,
  EMAIL_PORT: num(587),
  EMAIL_USER: optStr,
  EMAIL_PASSWORD: optStr,
  EMAIL_FROM: str('ShopSphere AI <no-reply@shopsphere.local>'),

  SMS_PROVIDER: z.enum(['none', 'twilio']).default('none'),
  SMS_API_KEY: optStr,
  SMS_ACCOUNT_SID: optStr,
  SMS_FROM: optStr,

  PAYMENT_PROVIDER: z.enum(['razorpay', 'test']).default('test'),
  RAZORPAY_KEY_ID: optStr,
  RAZORPAY_KEY_SECRET: optStr,
  RAZORPAY_WEBHOOK_SECRET: optStr,
  TEST_GATEWAY_SECRET: str('test-gateway-secret'),
  COD_ENABLED: bool(true),

  AI_PROVIDER: z.enum(['none', 'openai-compatible', 'groq', 'openrouter', 'gemini', 'ollama']).default('none'),
  AI_MODEL: optStr,
  AI_API_KEY: optStr,
  AI_BASE_URL: optStr,
  AI_TEMPERATURE: num(0.3),
  AI_MAX_TOKENS: num(800),
  AI_TIMEOUT_MS: num(30000),

  EMBEDDING_PROVIDER: z.enum(['local', 'openai-compatible', 'gemini', 'ollama']).default('local'),
  EMBEDDING_MODEL: optStr,
  EMBEDDING_API_KEY: optStr,
  EMBEDDING_BASE_URL: optStr,

  VECTOR_DATABASE_PROVIDER: z.enum(['local', 'atlas']).default('local'),
  VECTOR_DATABASE_URL: optStr,
  VECTOR_INDEX_NAME: str('knowledge_vector_index'),
  RAG_TOP_K: num(5),
  // Unset = auto: 0.1 for the local hash embedder (lower similarity scale), 0.2 for neural embedders.
  RAG_MIN_SCORE: z.preprocess((v) => (v === undefined || v === '' ? undefined : Number(v)), z.number().min(0).max(1).optional()),

  SPEECH_TO_TEXT_PROVIDER: z.enum(['none', 'openai-compatible', 'groq']).default('none'),
  SPEECH_TO_TEXT_API_KEY: optStr,
  SPEECH_TO_TEXT_BASE_URL: optStr,
  SPEECH_TO_TEXT_MODEL: str('whisper-large-v3'),

  EXPO_PUSH_ACCESS_TOKEN: optStr,

  LOG_LEVEL: str('info'),
  SEED_ADMIN_EMAIL: str('admin@shopsphere.local'),
  SEED_ADMIN_PASSWORD: str('Admin@12345'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
const env = parsed.data;

if (env.NODE_ENV === 'production') {
  const weak = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_KEY'].filter((k) => env[k].startsWith('dev-') || env[k].length < 32);
  if (weak.length) {
    // eslint-disable-next-line no-console
    console.error(`Refusing to start in production with weak secrets: ${weak.join(', ')}`);
    process.exit(1);
  }
  if (env.PAYMENT_PROVIDER === 'test') {
    // eslint-disable-next-line no-console
    console.error('PAYMENT_PROVIDER=test is not allowed in production');
    process.exit(1);
  }
}

env.isProd = env.NODE_ENV === 'production';
env.isTest = env.NODE_ENV === 'test';
env.corsOrigins = [env.CLIENT_URL, env.ADMIN_URL, ...env.EXTRA_CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)];

module.exports = env;
