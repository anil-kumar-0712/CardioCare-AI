const { AppError } = require("../utils/AppError");

// validate({ body: schema, query: schema, params: schema }) — replaces each part with parsed data.
const validate = (schemas) => (req, _res, next) => {
  for (const part of ["params", "query", "body"]) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
      return next(new AppError(400, details[0]?.message || "Invalid input", "VALIDATION_ERROR", details));
    }
    if (part === "query") req.validQuery = result.data; // req.query is read-only in Express 5
    else req[part] = result.data;
  }
  next();
};

module.exports = { validate };
