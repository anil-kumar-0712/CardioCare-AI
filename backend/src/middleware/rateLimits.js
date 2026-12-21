const rateLimit = require("express-rate-limit");

const json = (message) => ({ error: { code: "RATE_LIMITED", message } });
const skip = () => process.env.NODE_ENV === "test";

const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, skip, message: json("Too many requests") });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, skip, message: json("Too many attempts, try again later") });
const otpLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, skip, message: json("Too many codes requested, try again later") });
const aiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, skip, message: json("Please slow down a little") });

module.exports = { apiLimiter, authLimiter, otpLimiter, aiLimiter };
