import dotenv from 'dotenv';
dotenv.config();

export function validateProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    if (!process.env[name] || process.env[name]!.length < 32) {
      throw new Error(`${name} must be explicitly configured with at least 32 characters in production`);
    }
  }
}

const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, '') || undefined;

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: Number(process.env.PORT ?? 4000),
  MONGODB_URI: process.env.MONGODB_URI ?? 'mongodb://localhost:27017/webenglish',
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'change-me',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? 'change-me',
  JWT_ACCESS_TTL: process.env.JWT_ACCESS_TTL ?? '15m',
  JWT_REFRESH_TTL: process.env.JWT_REFRESH_TTL ?? '7d',
  BCRYPT_ROUNDS: Number(process.env.BCRYPT_ROUNDS ?? 12),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? renderUrl ?? 'http://localhost:5173',
  BASE_URL: process.env.BASE_URL ?? renderUrl ?? 'http://localhost:4000',
  JITSI_DOMAIN: process.env.JITSI_DOMAIN ?? 'meet.jit.si',
  JAAS_APP_ID: process.env.JAAS_APP_ID ?? 'vpaas-magic-cookie-webenglish',
  JAAS_API_KEY_ID: process.env.JAAS_API_KEY_ID ?? 'vpaas-magic-cookie-webenglish/sample-key',
  JAAS_PRIVATE_KEY: process.env.JAAS_PRIVATE_KEY ?? '',
  JAAS_RECORDING_ENABLED: process.env.JAAS_RECORDING_ENABLED === 'true',
  BANK_WEBHOOK_SECRET: process.env.BANK_WEBHOOK_SECRET ?? '',
  STUN_URLS: process.env.STUN_URLS ?? 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302',
  TURN_URLS: process.env.TURN_URLS ?? '',
  TURN_SECRET: process.env.TURN_SECRET ?? '',
  AI_PROVIDER: process.env.AI_PROVIDER ?? 'mock',
  AI_MODEL: process.env.AI_MODEL ?? 'mock',
  AI_API_KEY: process.env.AI_API_KEY ?? 'mock',
  PAYMENT_PROVIDER: (process.env.PAYMENT_PROVIDER ??
    (process.env.NODE_ENV === 'test' ? 'mock' : 'manual_bank_transfer')) as
    | 'mock'
    | 'manual_bank_transfer'
    | 'vnpay_sandbox',
  VNPAY_TMN_CODE: process.env.VNPAY_TMN_CODE ?? 'WEBENG01',
  VNPAY_HASH_SECRET: process.env.VNPAY_HASH_SECRET ?? 'WEBENGLISH_SANDBOX_SECRET_KEY_2026',
  VNPAY_URL: process.env.VNPAY_URL ?? 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  VNPAY_RETURN_URL:
    process.env.VNPAY_RETURN_URL ??
    (renderUrl ? `${renderUrl}/student/billing` : 'http://localhost:5173/student/billing'),
  MAIL_HOST: process.env.MAIL_HOST ?? 'localhost',
  MAIL_PORT: Number(process.env.MAIL_PORT ?? 1025),
  MAIL_USER: process.env.MAIL_USER ?? '',
  MAIL_PASS: process.env.MAIL_PASS ?? '',
  MAIL_PROVIDER: (process.env.MAIL_PROVIDER ?? (process.env.NODE_ENV === 'test' ? 'mock' : 'smtp')) as 'smtp' | 'mock',
  APP_FROM: process.env.APP_FROM ?? 'no-reply@webenglish.local',
  SMS_PROVIDER: (process.env.SMS_PROVIDER ?? 'mock') as 'mock' | 'webhook',
  SMS_WEBHOOK_URL: process.env.SMS_WEBHOOK_URL ?? '',
  SMS_API_KEY: process.env.SMS_API_KEY ?? '',
  WEB_URL: process.env.WEB_URL ?? process.env.CORS_ORIGIN ?? renderUrl ?? 'http://localhost:5173',
  BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() ?? '',
  BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '',
  BOOTSTRAP_ADMIN_NAME: process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'System Admin',
};
