const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["risk", "reading", "plan", "reminder", "sos", "system", "report"], default: "system" },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, maxlength: 500 },
    data: Object,
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
module.exports = mongoose.model("Notification", notificationSchema);
