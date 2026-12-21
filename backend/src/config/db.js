const dns = require("dns");
const mongoose = require("mongoose");

mongoose.set("strictQuery", true);

async function connectDB(uri) {
  if (uri.startsWith("mongodb+srv://")) {
    const servers = dns.getServers();
    // Node on some Windows networks defaults to loopback DNS (127.0.0.1), causing querySrv ECONNREFUSED.
    if (!servers.length || servers.every((s) => s === "127.0.0.1" || s === "::1")) {
      dns.setServers(["8.8.8.8", "1.1.1.1"]);
    }
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}

module.exports = { connectDB };
