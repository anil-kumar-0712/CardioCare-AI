const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const morgan = require("morgan");
const mongoose = require("mongoose");
const env = require("./config/env");
const { requireAuth } = require("./middleware/auth");
const { apiLimiter } = require("./middleware/rateLimits");
const { notFoundHandler, errorHandler } = require("./middleware/error");
const misc = require("./routes/misc");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: env.corsOrigins.length ? env.corsOrigins : false }));
app.use(express.json({ limit: "200kb" }));
if (env.nodeEnv !== "test") app.use(morgan(env.isProd ? "combined" : "dev"));

app.get("/health", (_req, res) =>
  res.json({ status: "ok", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" })
);

app.use("/share", require("./routes/share")); // public doctor links
app.use("/api", apiLimiter);
app.use("/api/auth", require("./routes/auth"));

// Everything below requires a valid access token.
app.use("/api", requireAuth);
app.use("/api/profile", require("./routes/profile"));
app.use("/api/readings", require("./routes/readings"));
app.use("/api/risk", require("./routes/risk"));
app.use("/api/records", require("./routes/records"));
app.use("/api/reminders", require("./routes/reminders"));
app.use("/api/plans", require("./routes/plans"));
app.use("/api/assistant", require("./routes/assistant"));
app.use("/api/notifications", misc.notifications);
app.use("/api/emergency", misc.emergency);
app.use("/api/analytics", misc.analytics);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
