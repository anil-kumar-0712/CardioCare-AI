const mongoose = require("mongoose");

const owner = { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true };

const dietPlanSchema = new mongoose.Schema(
  {
    userId: owner,
    calorieTarget: Number,
    sodiumLimitMg: Number,
    basis: Object, // profile snapshot + reasons the plan was shaped this way
    meals: [{ time: String, name: String, items: [String], note: String, _id: false }],
    recommendedFoods: [{ group: String, items: [String], _id: false }],
    limitFoods: [{ item: String, reason: String, _id: false }],
    tips: [String],
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const exercisePlanSchema = new mongoose.Schema(
  {
    userId: owner,
    level: { type: String, enum: ["gentle", "beginner", "standard"] },
    weeklyMinutesTarget: Number,
    dailyStepGoal: Number,
    requiresDoctorClearance: { type: Boolean, default: false },
    basis: Object,
    sessions: [{ day: String, activity: String, durationMin: Number, intensity: String, note: String, _id: false }],
    precautions: [String],
    logs: [
      {
        date: { type: Date, default: Date.now },
        activity: String,
        durationMin: { type: Number, min: 1, max: 600 },
        steps: { type: Number, min: 0, max: 100000 },
        perceivedEffort: { type: Number, min: 1, max: 10 },
      },
    ],
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = {
  DietPlan: mongoose.model("DietPlan", dietPlanSchema),
  ExercisePlan: mongoose.model("ExercisePlan", exercisePlanSchema),
};
