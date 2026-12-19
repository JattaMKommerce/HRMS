const path = require('path');
const { STORAGE_DIR } = require('../../config/paths');

/**
 * AI Interviews module settings. Everything comes from the HRMS environment (backend/.env locally,
 * hPanel on the live server): database, email, APP_URL, JWT_SECRET, STORAGE_DIR and the AI keys are
 * shared with the rest of the HRMS. AIB_* variables tune this module only and all have defaults.
 */
const env = (name, fallback = undefined) => {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
};
const int = (name, fallback) => {
  const n = parseInt(env(name, ''), 10);
  return Number.isFinite(n) ? n : fallback;
};

const isProd = env('NODE_ENV') === 'production';

const config = {
  isProd,
  isTest: env('NODE_ENV') === 'test',
  // Address of the HRMS web app; candidate links are APP_URL/interview/<token>.
  appUrl: (env('AIB_APP_URL', env('APP_URL', 'http://127.0.0.1:5173'))).replace(/\/+$/, ''),
  companyName: env('COMPANY_NAME', 'Jatta M Kommerce'),

  // Signs the short-lived recording playback links.
  mediaSecret: env('AIB_MEDIA_SECRET', env('JWT_SECRET', isProd ? undefined : 'dev-only-media-secret')),

  db: {
    host: env('DB_HOST', '127.0.0.1'),
    port: int('DB_PORT', 3306),
    user: env('DB_USER', 'root'),
    password: env('DB_PASSWORD', ''),
    database: env('DB_NAME', 'hrms_saas'),
    socketPath: env('DB_SOCKET') && env('DB_SOCKET') !== 'none' ? env('DB_SOCKET') : undefined,
  },

  // Recordings live in the HRMS private storage folder (never served directly).
  storageDir: path.join(env('AIB_STORAGE_DIR', STORAGE_DIR), env('AIB_STORAGE_DIR') ? '' : 'ai-interviews'),
  inviteExpiryDays: int('AIB_INVITE_EXPIRY_DAYS', 7),
  answerGraceSec: int('AIB_ANSWER_GRACE_SEC', 45),
  maxChunkBytes: int('AIB_MAX_CHUNK_MB', 12) * 1024 * 1024,
  maxImportRows: int('AIB_MAX_IMPORT_ROWS', 5000),

  // Candidates confirm a code sent to their email before starting (turned off when email is not set up).
  requireOtp: env('AIB_REQUIRE_OTP', 'true') !== 'false',
  otpTtlMin: int('AIB_OTP_TTL_MIN', 10),
  consentVersion: env('AIB_CONSENT_VERSION', '2026-12-v2'), // v2: terms and conditions (leaving the page ends the interview)
  hrContactEmail: env('AIB_HR_CONTACT_EMAIL', env('CAREERS_NOTIFY_EMAIL', env('GMAIL_USER', env('SMTP_USER')))),
  mediaRetentionDays: int('AIB_MEDIA_RETENTION_DAYS', 90),
  maxQuestionRestarts: int('AIB_MAX_QUESTION_RESTARTS', 2),

  mail: {
    // Bulk invites are spaced out so Gmail does not block the account.
    delayMs: int('AIB_MAIL_DELAY_MS', 1500),
  },

  // Same names the HRMS already uses for Stella AI.
  ai: {
    provider: (env('AIB_AI_PROVIDER', env('AI_PROVIDER', '')) || '').toLowerCase(),
    passes: Math.min(Math.max(int('AIB_EVAL_PASSES', 2), 1), 3),
    anthropicModel: env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
    groqKey: env('GROQ_API_KEY'),
    groqModel: env('GROQ_MODEL', 'openai/gpt-oss-120b'),
    geminiKey: env('GEMINI_API_KEY'),
    geminiModel: env('GEMINI_MODEL', 'gemini-2.5-flash'),
    openaiKey: env('OPENAI_API_KEY'),
    openaiModel: env('OPENAI_MODEL', 'gpt-4o-mini'),
  },
};

module.exports = { config };
