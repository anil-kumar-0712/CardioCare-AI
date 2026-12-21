const multer = require("multer");
const env = require("../config/env");

function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `No route ${req.method} ${req.path}` } });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let code = err.code || "SERVER_ERROR";
  let message = err.message || "Something went wrong";
  let details = err.details;

  if (err.name === "ValidationError") {
    status = 400; code = "VALIDATION_ERROR";
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = details[0]?.message || "Invalid data";
  } else if (err.name === "CastError") {
    status = 400; code = "BAD_ID"; message = "Invalid id";
  } else if (err.code === 11000) {
    status = 409; code = "DUPLICATE"; message = "Already exists";
  } else if (err instanceof multer.MulterError) {
    status = 400; code = "UPLOAD_ERROR";
    message = err.code === "LIMIT_FILE_SIZE" ? `File too large (max ${env.maxUploadMb} MB)` : err.message;
  } else if (err.type === "entity.parse.failed") {
    status = 400; code = "BAD_JSON"; message = "Malformed JSON";
  }

  if (status >= 500) {
    console.error(err);
    if (env.isProd) message = "Something went wrong";
  }
  res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
}

module.exports = { notFoundHandler, errorHandler };
