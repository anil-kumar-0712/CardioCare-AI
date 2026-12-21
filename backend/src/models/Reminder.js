const mongoose = require("mongoose");

const reminderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: ["medication", "exercise", "water", "checkup", "custom"], required: true },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    message: { type: String, trim: true, maxlength: 200 },
    times: {
      type: [{ type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ }],
      validate: [(v) => v.length >= 1 && v.length <= 12, "1-12 times required"],
    },
    daysOfWeek: { type: [{ type: Number, min: 0, max: 6 }], default: [0, 1, 2, 3, 4, 5, 6] },
    startDate: { type: Date, default: Date.now },
    endDate: Date,
    medication: { name: String, dose: String },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Reminder", reminderSchema);
