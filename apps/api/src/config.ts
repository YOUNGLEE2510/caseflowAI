import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { z } from "zod";

// Resolve relative to this module so `npm run dev` from the monorepo root and
// package-local commands load the same server-only configuration.
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(moduleDirectory, "../.env") });

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  DOMAIN_PROFILE: z.enum(["rental"]).default("rental"),
  CASE_TRIAGE_MODE: z.enum(["background", "inline"]).default(process.env.VERCEL === "1" ? "inline" : "background"),
  RELATED_CASE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.5),
  DEPLOYMENT_MODE: z.enum(["local", "pilot"]).default("local"),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).default(365),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default(""),
  LLM_ALLOWED_ORGANIZATIONS: z.string().default(""),
  LLM_USER_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(100).default(5),
  LLM_DAILY_LIMIT_PER_ORG: z.coerce.number().int().min(1).max(100000).default(200),
  API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(10000).default(100),
  OAUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(5).max(10000).default(30),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().default("caseflow_ai"),
  JWT_SECRET: z.string().min(24),
  EMAIL_ENCRYPTION_KEY: z.preprocess(value => value === "" ? undefined : value, z.string().regex(/^[a-f0-9]{64}$/i).optional()),
  MFA_ENCRYPTION_KEY: z.preprocess(value => value === "" ? undefined : value, z.string().regex(/^[a-f0-9]{64}$/i).optional()),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  STORAGE_PROVIDER: z.enum(["local", "s3", "cloudinary"]).default("local"),
  CLOUDINARY_CLOUD_NAME: z.preprocess(value => value === "" ? undefined : value, z.string().regex(/^[a-zA-Z0-9_-]+$/).optional()),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  // Web push (Firebase Cloud Messaging). Off unless all five are set. Only the service account is a secret.
  FIREBASE_SERVICE_ACCOUNT: z.string().trim().default(""),
  FIREBASE_WEB_API_KEY: z.string().trim().default(""),
  FIREBASE_APP_ID: z.string().trim().default(""),
  FIREBASE_MESSAGING_SENDER_ID: z.string().trim().default(""),
  FIREBASE_VAPID_KEY: z.string().trim().default(""),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("caseflow-files"),
  S3_ACCESS_KEY: z.string().default(""),
  S3_SECRET_KEY: z.string().default(""),
  MALWARE_SCAN_MODE: z.enum(["disabled", "clamav", "cloudmersive"]).default("disabled"),
  // Hosted scanner for serverless deployments, where no ClamAV daemon can run beside the API.
  CLOUDMERSIVE_API_KEY: z.string().trim().default(""),
  CLOUDMERSIVE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
  CLAMAV_HOST: z.string().default("127.0.0.1"),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  CLAMAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
  WEB_ORIGIN: z.string().url().refine(value => ["http:", "https:"].includes(new URL(value).protocol), "Web origin must use HTTP or HTTPS").default("http://localhost:5173"),
  GOOGLE_OAUTH_CLIENT_ID: z.string().trim().default(""),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().trim().default(""),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().trim().default(""),
  GOOGLE_OAUTH_HOSTED_DOMAINS: z.string().trim().default(""),
  AI_SERVICE_URL: z.string().url().default("http://127.0.0.1:8001"),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
  AI_INTERNAL_TOKEN: z.string().default(""),
  AI_FALLBACK_KEYWORDS: z.preprocess((value) => {
    if (typeof value !== "string" || !value.trim()) return undefined;
    try { return JSON.parse(value); } catch { return value; }
  }, z.record(z.string(), z.array(z.string().trim().min(1).max(100)).min(1).max(100)).optional()),
  SLA_CHECK_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1_440).default(15),
  SLA_CHECK_ON_START: z
    .string()
    .default("true")
    .transform((value) => value === "true"),
  AUTO_SEED: z
    .string()
    .default("false")
    .transform((value) => value === "true"),
  LOG_LEVEL: z.string().default("dev"),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().trim().optional()
}).superRefine((value, ctx) => {
  if (value.DEPLOYMENT_MODE === "pilot") {
    if (!value.WEB_ORIGIN.startsWith("https://")) ctx.addIssue({ code: "custom", path: ["WEB_ORIGIN"], message: "Pilot web origin must use HTTPS" });
    if (!value.MFA_ENCRYPTION_KEY) ctx.addIssue({ code: "custom", path: ["MFA_ENCRYPTION_KEY"], message: "Pilot MFA encryption key is required" });
    if (!value.EMAIL_ENCRYPTION_KEY) ctx.addIssue({ code: "custom", path: ["EMAIL_ENCRYPTION_KEY"], message: "Pilot email encryption key is required" });
    if (value.AUTO_SEED) ctx.addIssue({ code: "custom", path: ["AUTO_SEED"], message: "Pilot deployments must not seed sample users" });
    if (!value.AI_INTERNAL_TOKEN) ctx.addIssue({ code: "custom", path: ["AI_INTERNAL_TOKEN"], message: "Pilot AI authentication is required" });
    if (!new URL(value.MONGODB_URI).username) ctx.addIssue({ code: "custom", path: ["MONGODB_URI"], message: "Pilot Mongo authentication is required" });
    if (value.MALWARE_SCAN_MODE === "disabled") ctx.addIssue({ code: "custom", path: ["MALWARE_SCAN_MODE"], message: "Pilot attachment scanning is required" });
  }
  if (value.MALWARE_SCAN_MODE === "cloudmersive" && !value.CLOUDMERSIVE_API_KEY) {
    ctx.addIssue({ code: "custom", path: ["CLOUDMERSIVE_API_KEY"], message: "Cloudmersive scanning needs an API key" });
  }
  if (value.STORAGE_PROVIDER === "s3" && (!value.S3_ACCESS_KEY || !value.S3_SECRET_KEY)) {
    ctx.addIssue({ code: "custom", path: ["STORAGE_PROVIDER"], message: "S3 credentials are required" });
  }
  if (value.STORAGE_PROVIDER === "cloudinary" && (!value.CLOUDINARY_CLOUD_NAME || !value.CLOUDINARY_API_KEY || !value.CLOUDINARY_API_SECRET)) {
    ctx.addIssue({ code: "custom", path: ["STORAGE_PROVIDER"], message: "Cloudinary server credentials are required" });
  }
});

const isTestEnv = process.env.NODE_ENV === "test";

const envSource = isTestEnv
  ? {
      MONGODB_URI: "mongodb://127.0.0.1:27017/caseflow_test",
      JWT_SECRET: "test-secret-with-at-least-24-characters",
      STORAGE_PROVIDER: "local",
      ...process.env
    }
  : process.env;

const parsed = envSchema.safeParse(envSource);

if (!parsed.success) {
  console.error("Invalid environment configuration", parsed.error.flatten().fieldErrors);
  if (isTestEnv) {
    throw new Error(`Invalid environment configuration in test mode: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  process.exit(1);
}

export const config = parsed.data;
