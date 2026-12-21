const mongoose = require("mongoose");

const riskAssessmentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    inputs: { type: Object, required: true },
    probability: { type: Number, min: 0, max: 1, required: true },
    riskCategory: { type: String, enum: ["low", "moderate", "high"], required: true },
    contributingFactors: [
      { feature: String, label: String, value: String, impact: Number, direction: String, _id: false },
    ],
    missingInputs: [String],
    modelVersion: String,
    disclaimer: String,
  },
  { timestamps: true }
);

riskAssessmentSchema.index({ userId: 1, createdAt: -1 });
module.exports = mongoose.model("RiskAssessment", riskAssessmentSchema);
