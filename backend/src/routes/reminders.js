const express = require("express");
const { z } = require("zod");
const Reminder = require("../models/Reminder");
const { validate } = require("../middleware/validate");
const { notFound } = require("../utils/AppError");

const router = express.Router();
const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

const body = z
  .object({
    type: z.enum(["medication", "exercise", "water", "checkup", "custom"]),
    title: z.string().trim().min(1).max(80),
    message: z.string().trim().max(200).optional(),
    times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)")).min(1).max(12),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([0, 1, 2, 3, 4, 5, 6]),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    medication: z.object({ name: z.string().trim().min(1).max(80), dose: z.string().trim().max(40).optional() }).optional(),
    active: z.boolean().default(true),
  })
  .refine((b) => b.type !== "medication" || b.medication, { message: "Medication name is required", path: ["medication"] });

router.get("/", async (req, res) => {
  res.json({ reminders: await Reminder.find({ userId: req.userId }).sort({ createdAt: -1 }) });
});

router.post("/", validate({ body }), async (req, res) => {
  res.status(201).json({ reminder: await Reminder.create({ ...req.body, userId: req.userId }) });
});

router.put("/:id", validate({ params: idParam, body }), async (req, res) => {
  const reminder = await Reminder.findOneAndUpdate({ _id: req.params.id, userId: req.userId }, req.body, { new: true, runValidators: true });
  if (!reminder) throw notFound("Reminder");
  res.json({ reminder });
});

router.patch("/:id/toggle", validate({ params: idParam }), async (req, res) => {
  const reminder = await Reminder.findOne({ _id: req.params.id, userId: req.userId });
  if (!reminder) throw notFound("Reminder");
  reminder.active = !reminder.active;
  await reminder.save();
  res.json({ reminder });
});

router.delete("/:id", validate({ params: idParam }), async (req, res) => {
  const r = await Reminder.findOneAndDelete({ _id: req.params.id, userId: req.userId });
  if (!r) throw notFound("Reminder");
  res.json({ message: "Deleted" });
});

module.exports = router;
