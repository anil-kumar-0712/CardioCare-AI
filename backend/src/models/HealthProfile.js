const mongoose = require("mongoose");

const healthProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    dateOfBirth: { type: Date, required: true },
    gender: { type: String, enum: ["male", "female", "other"], required: true },
    heightCm: { type: Number, min: 90, max: 250, required: true },
    weightKg: { type: Number, min: 25, max: 300, required: true },
    systolicBp: { type: Number, min: 70, max: 250 },
    diastolicBp: { type: Number, min: 40, max: 150 },
    totalCholesterol: { type: Number, min: 80, max: 700 }, // mg/dL
    fastingGlucose: { type: Number, min: 40, max: 600 }, // mg/dL
    smoking: { type: String, enum: ["never", "former", "current"], default: "never" },
    alcohol: { type: String, enum: ["none", "occasional", "regular", "heavy"], default: "none" },
    familyHistory: { type: Boolean, default: false }, // heart disease in parent/sibling
    activityLevel: { type: String, enum: ["sedentary", "light", "moderate", "active"], default: "light" },
    dietPreference: { type: String, enum: ["vegetarian", "non_vegetarian", "eggetarian", "vegan"], default: "vegetarian" },
    allergies: { type: [String], default: [] },
    // Restrictions confirmed by the user's doctor; drive the exercise planner.
    medicalRestrictions: {
      type: [String],
      enum: ["recent_heart_event", "uncontrolled_bp", "joint_problems", "diabetes", "breathing_problems", "pregnancy"],
      default: [],
    },
    medications: { type: [{ name: String, dose: String, _id: false }], default: [] },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

healthProfileSchema.virtual("age").get(function age() {
  if (!this.dateOfBirth) return undefined;
  const d = new Date(this.dateOfBirth);
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a -= 1;
  return a;
});

healthProfileSchema.virtual("bmi").get(function bmi() {
  if (!this.heightCm || !this.weightKg) return undefined;
  return Math.round((this.weightKg / (this.heightCm / 100) ** 2) * 10) / 10;
});

module.exports = mongoose.model("HealthProfile", healthProfileSchema);
