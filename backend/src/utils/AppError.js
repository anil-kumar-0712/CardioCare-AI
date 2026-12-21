class AppError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const notFound = (what = "Resource") => new AppError(404, `${what} not found`, "NOT_FOUND");

module.exports = { AppError, notFound };
