const mongoose = require("mongoose");

const TYPES = ["blood_pressure", "heart_rate", "weight", "blood_glucose"];

const healthReadingSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: TYPES, required: true },
    systolic: { type: Number, min: 60, max: 260 },
    diastolic: { type: Number, min: 30, max: 160 },
    bpm: { type: Number, min: 25, max: 250 },
    weightKg: { type: Number, min: 25, max: 300 },
    glucose: { type: Number, min: 20, max: 700 }, // mg/dL
    glucoseContext: { type: String, enum: ["fasting", "post_meal", "random"] },
    measuredAt: { type: Date, default: Date.now },
    note: { type: String, maxlength: 300 },
  },
  { timestamps: true }
);

healthReadingSchema.index({ userId: 1, type: 1, measuredAt: -1 });

// Ensure the fields for each type are present.
healthReadingSchema.pre("validate", function check(next) {
  const need = {
    blood_pressure: ["systolic", "diastolic"],
    heart_rate: ["bpm"],
    weight: ["weightKg"],
    blood_glucose: ["glucose"],
  }[this.type];
  const missing = (need || []).filter((f) => this[f] == null);
  if (missing.length) this.invalidate(missing[0], `${missing.join(", ")} required for ${this.type}`);
  next();
});

healthReadingSchema.statics.TYPES = TYPES;
module.exports = mongoose.model("HealthReading", healthReadingSchema);
