const express = require("express");
const { z } = require("zod");
const HealthProfile = require("../models/HealthProfile");
const RiskAssessment = require("../models/RiskAssessment");
const { DietPlan, ExercisePlan } = require("../models/Plans");
const { validate } = require("../middleware/validate");
const { AppError } = require("../utils/AppError");
const { buildDietPlan } = require("../services/dietPlanner");
const { buildExercisePlan } = require("../services/exercisePlanner");
const { notify } = require("../services/notify");

const router = express.Router();

async function inputs(userId) {
  const profile = await HealthProfile.findOne({ userId });
  if (!profile) throw new AppError(400, "Complete your health profile first", "PROFILE_REQUIRED");
  const risk = await RiskAssessment.findOne({ userId }).sort({ createdAt: -1 }).lean();
  return { p: profile.toObject({ virtuals: true }), risk };
}

// ---------- Diet
router.get("/diet", async (req, res) => {
  res.json({ plan: await DietPlan.findOne({ userId: req.userId, active: true }).sort({ createdAt: -1 }) });
});

router.post("/diet/generate", async (req, res) => {
  const { p, risk } = await inputs(req.userId);
  await DietPlan.updateMany({ userId: req.userId, active: true }, { active: false });
  const plan = await DietPlan.create({ ...buildDietPlan(p, risk), userId: req.userId });
  await notify(req.userId, { type: "plan", title: "Your diet plan is ready", body: `${plan.calorieTarget} kcal/day, sodium under ${plan.sodiumLimitMg} mg.` });
  res.status(201).json({ plan });
});

// ---------- Exercise
router.get("/exercise", async (req, res) => {
  res.json({ plan: await ExercisePlan.findOne({ userId: req.userId, active: true }).sort({ createdAt: -1 }) });
});

router.post("/exercise/generate", async (req, res) => {
  const { p, risk } = await inputs(req.userId);
  const old = await ExercisePlan.findOne({ userId: req.userId, active: true }).sort({ createdAt: -1 });
  await ExercisePlan.updateMany({ userId: req.userId, active: true }, { active: false });
  const plan = await ExercisePlan.create({ ...buildExercisePlan(p, risk), userId: req.userId, logs: old?.logs || [] });
  await notify(req.userId, { type: "plan", title: "Your exercise plan is ready", body: `${plan.weeklyMinutesTarget} min a week, ${plan.dailyStepGoal} steps a day.` });
  res.status(201).json({ plan });
});

router.post(
  "/exercise/log",
  validate({
    body: z.object({
      activity: z.string().trim().min(2).max(80),
      durationMin: z.number().int().min(1).max(600),
      steps: z.number().int().min(0).max(100000).optional(),
      perceivedEffort: z.number().int().min(1).max(10).optional(),
      date: z.coerce.date().max(new Date(Date.now() + 60e3)).optional(),
    }),
  }),
  async (req, res) => {
    const plan = await ExercisePlan.findOneAndUpdate(
      { userId: req.userId, active: true },
      { $push: { logs: { ...req.body, date: req.body.date || new Date() } } },
      { new: true, sort: { createdAt: -1 } }
    );
    if (!plan) throw new AppError(400, "Generate an exercise plan first", "PLAN_REQUIRED");
    res.status(201).json({ plan });
  }
);

module.exports = router;
