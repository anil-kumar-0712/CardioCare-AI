const Notification = require("../models/Notification");

// Creates an in-app notification. (Push delivery via FCM/Expo can be added here later.)
async function notify(userId, { type = "system", title, body, data }) {
  try {
    await Notification.create({ userId, type, title, body, data });
  } catch (err) {
    console.error("notify failed", err.message);
  }
}

module.exports = { notify };
