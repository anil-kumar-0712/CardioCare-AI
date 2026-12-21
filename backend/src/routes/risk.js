const express = require("express");
const { z } = require("zod");
const RiskAssessment = require("../models/RiskAssessment");
const HealthProfile = require("../models/HealthProfile");
const { validate } = require("../middleware/validate");
const { notFound } = require("../utils/AppError");
const ml = require("../services/mlClient");
const { notify } = require("../services/notify");

const router = express.Router();

// Mirrors the FastAPI schema; Express validates first so bad input never reaches the model.
const assessBody = z.object({
  age: z.number().int().min(18).max(100),
  sex: z.enum(["male", "female"]),
  chest_pain_type: z.enum(["typical_angina", "atypical_angina", "non_anginal", "asymptomatic"]),
  resting_bp: z.number().int().min(70).max(250),
  cholesterol: z.number().int().min(80).max(700).optional(),
  fasting_blood_sugar_high: z.boolean().optional(),
  resting_ecg: z.enum(["normal", "st_t_abnormality", "lv_hypertrophy"]).optional(),
  max_heart_rate: z.number().int().min(60).max(220).optional(),
  exercise_angina: z.boolean().optional(),
  st_depression: z.number().min(-3).max(7).optional(),
});

// Pre-fill the form from the saved health profile.
router.get("/prefill", async (req, res) => {
  const p = await HealthProfile.findOne({ userId: req.userId });
  if (!p) return res.json({ prefill: {} });
  const o = p.toObject({ virtuals: true });
  res.json({
    prefill: {
      age: o.age,
      sex: o.gender === "female" ? "female" : o.gender === "male" ? "male" : undefined,
      resting_bp: o.systolicBp,
      cholesterol: o.totalCholesterol,
      fasting_blood_sugar_high: o.fastingGlucose != null ? o.fastingGlucose > 120 : undefined,
    },
  });
});

router.post("/assess", validate({ body: assessBody }), async (req, res) => {
  const result = await ml.predict(req.body);
  const assessment = await RiskAssessment.create({
    userId: req.userId,
    inputs: req.body,
    probability: result.probability,
    riskCategory: result.risk_category,
    contributingFactors: result.contributing_factors,
    missingInputs: result.missing_inputs,
    modelVersion: result.model_version,
    disclaimer: result.disclaimer,
  });
  if (assessment.riskCategory === "high") {
    await notify(req.userId, {
      type: "risk",
      title: "High risk estimate",
      body: "Your estimate is in the high band. Please book a check-up with a doctor and take this report with you.",
      data: { assessmentId: assessment._id },
    });
  }
  res.status(201).json({ assessment });
});

router.get("/history", validate({ query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }) }), async (req, res) => {
  const items = await RiskAssessment.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(req.validQuery.limit).lean();
  res.json({ assessments: items });
});

router.get("/model-info", async (_req, res) => {
  res.json(await ml.modelInfo());
});

router.get("/:id", validate({ params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }) }), async (req, res) => {
  const a = await RiskAssessment.findOne({ _id: req.params.id, userId: req.userId });
  if (!a) throw notFound("Assessment");
  res.json({ assessment: a });
});

module.exports = router;
