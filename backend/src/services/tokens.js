const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../config/env");

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

function signAccess(userId) {
  return jwt.sign({ sub: String(userId) }, env.jwtSecret, { expiresIn: env.accessTtl });
}

// Opaque refresh token; only its hash is stored, so a DB leak cannot be replayed.
function newRefresh() {
  const token = crypto.randomBytes(48).toString("hex");
  return { token, hash: sha256(token), expiresAt: new Date(Date.now() + env.refreshDays * 864e5) };
}

// 6-digit OTP, stored bcrypt-hashed with a 10-minute expiry and 5 attempts.
async function newOtp(purpose) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  return { code, record: { hash: await bcrypt.hash(code, 10), purpose, expiresAt: new Date(Date.now() + 10 * 60e3), attempts: 0 } };
}

module.exports = { sha256, signAccess, newRefresh, newOtp };
