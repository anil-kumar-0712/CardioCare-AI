const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { AppError } = require("../utils/AppError");

// Verifies the Bearer access token and sets req.userId. Every data route uses req.userId
// (never an id from the request body) so users can only reach their own records.
function requireAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return next(new AppError(401, "Authentication required", "NO_TOKEN"));
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    req.userId = payload.sub;
    next();
  } catch (err) {
    const expired = err.name === "TokenExpiredError";
    next(new AppError(401, expired ? "Session expired" : "Invalid token", expired ? "TOKEN_EXPIRED" : "BAD_TOKEN"));
  }
}

module.exports = { requireAuth };
