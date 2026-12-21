const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const required = ["MONGO_URI", "JWT_ACCESS_SECRET", "ML_INTERNAL_KEY"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length && process.env.NODE_ENV !== "test") {
  console.error(`Missing required env vars: ${missing.join(", ")} (see .env.example)`);
  process.exit(1);
}

const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  corsOrigins: (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_ACCESS_SECRET,
  accessTtl: process.env.ACCESS_TOKEN_TTL || "15m",
  refreshDays: Number(process.env.REFRESH_TOKEN_DAYS || 30),
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.MAIL_FROM || "CardioCare AI <no-reply@cardiocare.local>",
  },
  mailWebhook: {
    url: process.env.MAIL_WEBHOOK_URL || "",
    secret: process.env.MAIL_WEBHOOK_SECRET || "",
  },
  mlUrl: process.env.ML_SERVICE_URL || "http://127.0.0.1:8000",
  mlKey: process.env.ML_INTERNAL_KEY,
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    chatModel: process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash",
    embedModel: process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001",
    vectorIndex: process.env.VECTOR_INDEX_NAME || "knowledge_vector_index",
  },
  uploadDir: path.resolve(__dirname, "..", "..", process.env.UPLOAD_DIR || "uploads"),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || "http://localhost:4000",
  emergencyNumber: process.env.EMERGENCY_NUMBER || "112",
  ambulanceNumber: process.env.AMBULANCE_NUMBER || "108",
};

module.exports = env;
