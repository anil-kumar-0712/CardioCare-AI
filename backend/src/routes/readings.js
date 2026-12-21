const express = require("express");
const { z } = require("zod");
const HealthReading = require("../models/HealthReading");
const HealthProfile = require("../models/HealthProfile");
const { validate } = require("../middleware/validate");
const { notFound } = require("../utils/AppError");
const { notify } = require("../services/notify");

const router = express.Router();
const id = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });
const when = z.coerce.date().max(new Date(Date.now() + 5 * 60e3), "Date cannot be in the future").optional();

const readingBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("blood_pressure"), systolic: z.number().int().min(60).max(260), diastolic: z.number().int().min(30).max(160), measuredAt: when, note: z.string().max(300).optional() }),
  z.object({ type: z.literal("heart_rate"), bpm: z.number().int().min(25).max(250), measuredAt: when, note: z.string().max(300).optional() }),
  z.object({ type: z.literal("weight"), weightKg: z.number().min(25).max(300), measuredAt: when, note: z.string().max(300).optional() }),
  z.object({ type: z.literal("blood_glucose"), glucose: z.number().min(20).max(700), glucoseContext: z.enum(["fasting", "post_meal", "random"]), measuredAt: when, note: z.string().max(300).optional() }),
]).refine((b) => b.type !== "blood_pressure" || b.systolic > b.diastolic, { message: "Systolic must be higher than diastolic", path: ["systolic"] });

// Flags based on AHA BP categories and ADA glucose thresholds (informational only).
function flag(r) {
  if (r.type === "blood_pressure") {
    if (r.systolic > 180 || r.diastolic > 120) return { level: "critical", text: "Very high BP (over 180/120). If you have chest pain, breathlessness, weakness or vision changes, call 112/108 now. Otherwise re-check in 5 minutes and contact your doctor today." };
    if (r.systolic >= 140 || r.diastolic >= 90) return { level: "high", text: "High blood pressure (stage 2 range). Discuss with your doctor." };
    if (r.systolic >= 130 || r.diastolic >= 80) return { level: "elevated", text: "Above the normal range (stage 1 range)." };
    if (r.systolic >= 120) return { level: "elevated", text: "Elevated blood pressure." };
    if (r.systolic < 90 || r.diastolic < 60) return { level: "low", text: "Low blood pressure. Tell your doctor if you feel dizzy or faint." };
  }
  if (r.type === "heart_rate") {
    if (r.bpm > 120 || r.bpm < 40) return { level: "high", text: "Resting heart rate is outside the usual range. Seek care if you feel unwell." };
    if (r.bpm > 100 || r.bpm < 50) return { level: "elevated", text: "Resting heart rate is outside 50-100 bpm." };
  }
  if (r.type === "blood_glucose") {
    if (r.glucose < 70) return { level: "high", text: "Low blood sugar. Take 15 g of fast sugar and re-check in 15 minutes." };
    if (r.glucose > 300) return { level: "high", text: "Very high blood sugar. Contact your doctor." };
    if (r.glucoseContext === "fasting" && r.glucose >= 126) return { level: "elevated", text: "Fasting glucose is in the diabetes range (126 or more). Confirm with a lab test." };
    if (r.glucoseContext === "fasting" && r.glucose >= 100) return { level: "elevated", text: "Fasting glucose is in the prediabetes range (100-125)." };
  }
  return { level: "normal", text: "" };
}

router.post("/", validate({ body: readingBody }), async (req, res) => {
  const reading = await HealthReading.create({ ...req.body, userId: req.userId });
  const status = flag(reading);
  if (reading.type === "weight") await HealthProfile.updateOne({ userId: req.userId }, { weightKg: reading.weightKg });
  if (["critical", "high"].includes(status.level)) {
    await notify(req.userId, { type: "reading", title: "Reading needs attention", body: status.text, data: { readingId: reading._id } });
  }
  res.status(201).json({ reading, status });
});

router.get(
  "/",
  validate({
    query: z.object({
      type: z.enum(["blood_pressure", "heart_rate", "weight", "blood_glucose"]).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    }),
  }),
  async (req, res) => {
    const { type, from, to, limit } = req.validQuery;
    const q = { userId: req.userId };
    if (type) q.type = type;
    if (from || to) q.measuredAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
    const readings = await HealthReading.find(q).sort({ measuredAt: -1 }).limit(limit).lean();
    res.json({ readings: readings.map((r) => ({ ...r, status: flag(r) })) });
  }
);

router.get("/latest", async (req, res) => {
  const latest = {};
  for (const type of HealthReading.TYPES) {
    const r = await HealthReading.findOne({ userId: req.userId, type }).sort({ measuredAt: -1 }).lean();
    latest[type] = r ? { ...r, status: flag(r) } : null;
  }
  res.json({ latest });
});

router.delete("/:id", validate({ params: id }), async (req, res) => {
  const r = await HealthReading.findOneAndDelete({ _id: req.params.id, userId: req.userId });
  if (!r) throw notFound("Reading");
  res.json({ message: "Deleted" });
});

module.exports = router;
module.exports.flag = flag;
