const express = require("express");
const { z } = require("zod");
const HealthProfile = require("../models/HealthProfile");
const { validate } = require("../middleware/validate");
const { notFound } = require("../utils/AppError");

const router = express.Router();

const profileBody = z
  .object({
    dateOfBirth: z.coerce.date().refine((d) => {
      const age = (Date.now() - d) / 31557600000;
      return age >= 18 && age <= 110;
    }, "You must be 18 or older"),
    gender: z.enum(["male", "female", "other"]),
    heightCm: z.number().min(90).max(250),
    weightKg: z.number().min(25).max(300),
    systolicBp: z.number().int().min(70).max(250).optional(),
    diastolicBp: z.number().int().min(40).max(150).optional(),
    totalCholesterol: z.number().min(80).max(700).optional(),
    fastingGlucose: z.number().min(40).max(600).optional(),
    smoking: z.enum(["never", "former", "current"]),
    alcohol: z.enum(["none", "occasional", "regular", "heavy"]),
    familyHistory: z.boolean(),
    activityLevel: z.enum(["sedentary", "light", "moderate", "active"]),
    dietPreference: z.enum(["vegetarian", "non_vegetarian", "eggetarian", "vegan"]),
    allergies: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    medicalRestrictions: z
      .array(z.enum(["recent_heart_event", "uncontrolled_bp", "joint_problems", "diabetes", "breathing_problems", "pregnancy"]))
      .default([]),
    medications: z.array(z.object({ name: z.string().trim().min(1).max(80), dose: z.string().trim().max(40).optional() })).max(30).default([]),
  })
  .refine((b) => (b.systolicBp == null) === (b.diastolicBp == null), { message: "Enter both systolic and diastolic BP", path: ["diastolicBp"] })
  .refine((b) => b.systolicBp == null || b.systolicBp > b.diastolicBp, { message: "Systolic must be higher than diastolic", path: ["systolicBp"] });

router.get("/", async (req, res) => {
  const profile = await HealthProfile.findOne({ userId: req.userId });
  if (!profile) throw notFound("Health profile");
  res.json({ profile });
});

router.put("/", validate({ body: profileBody }), async (req, res) => {
  const profile = await HealthProfile.findOneAndUpdate(
    { userId: req.userId },
    { $set: { ...req.body, userId: req.userId } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.json({ profile });
});

module.exports = router;
