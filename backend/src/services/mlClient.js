const env = require("../config/env");
const { AppError } = require("../utils/AppError");

async function call(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(env.mlUrl + path, {
      method,
      headers: { "Content-Type": "application/json", "X-Internal-Key": env.mlKey },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new AppError(503, "Prediction service is unavailable. Please try again shortly.", "ML_UNAVAILABLE");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 422) {
    const first = data.detail?.[0];
    throw new AppError(400, first ? `${first.loc?.slice(-1)[0]}: ${first.msg}` : "Invalid prediction input", "VALIDATION_ERROR", data.detail);
  }
  if (!res.ok) throw new AppError(502, "Prediction service error", "ML_ERROR");
  return data;
}

module.exports = {
  predict: (inputs) => call("/predict", { method: "POST", body: inputs }),
  modelInfo: () => call("/model-info"),
};
