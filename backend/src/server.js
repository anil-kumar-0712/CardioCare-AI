const env = require("./config/env");
const { connectDB } = require("./config/db");
const app = require("./app");

connectDB(env.mongoUri)
  .then(() => {
    app.listen(env.port, "0.0.0.0", () => console.log(`CardioCare API on http://localhost:${env.port}`));
  })
  .catch((err) => {
    console.error("Failed to start:", err.message);
    process.exit(1);
  });
