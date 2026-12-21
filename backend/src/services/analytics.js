const mongoose = require("mongoose");
const HealthReading = require("../models/HealthReading");
const RiskAssessment = require("../models/RiskAssessment");
const { ExercisePlan } = require("../models/Plans");

const FIELDS = {
  blood_pressure: ["systolic", "diastolic"],
  heart_rate: ["bpm"],
  weight: ["weightKg"],
  blood_glucose: ["glucose"],
};

async function statsFor(userId, from, to) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const out = {};
  for (const [type, fields] of Object.entries(FIELDS)) {
    const group = { _id: null, count: { $sum: 1 } };
    for (const f of fields) {
      group[`${f}Avg`] = { $avg: `$${f}` };
      group[`${f}Min`] = { $min: `$${f}` };
      group[`${f}Max`] = { $max: `$${f}` };
    }
    const [row] = await HealthReading.aggregate([
      { $match: { userId: uid, type, measuredAt: { $gte: from, $lt: to } } },
      { $group: group },
    ]);
    if (row) {
      delete row._id;
      for (const k of Object.keys(row)) if (typeof row[k] === "number") row[k] = Math.round(row[k] * 10) / 10;
    }
    out[type] = row || { count: 0 };
  }
  return out;
}

function trend(curr, prev, field) {
  const a = curr?.[`${field}Avg`];
  const b = prev?.[`${field}Avg`];
  if (a == null || b == null) return null;
  return Math.round((a - b) * 10) / 10;
}

async function summary(userId, period = "week") {
  const days = period === "month" ? 30 : 7;
  const to = new Date();
  const from = new Date(to - days * 864e5);
  const prevFrom = new Date(from - days * 864e5);

  const [current, previous, assessments, plan] = await Promise.all([
    statsFor(userId, from, to),
    statsFor(userId, prevFrom, from),
    RiskAssessment.find({ userId }).sort({ createdAt: -1 }).limit(12).select("probability riskCategory createdAt").lean(),
    ExercisePlan.findOne({ userId, active: true }).lean(),
  ]);

  const trends = {};
  for (const [type, fields] of Object.entries(FIELDS)) {
    trends[type] = Object.fromEntries(fields.map((f) => [f, trend(current[type], previous[type], f)]));
  }

  let exercise = null;
  if (plan) {
    const logs = (plan.logs || []).filter((l) => new Date(l.date) >= from);
    const minutes = logs.reduce((s, l) => s + (l.durationMin || 0), 0);
    const activeDays = new Set(logs.map((l) => new Date(l.date).toISOString().slice(0, 10))).size;
    const target = period === "month" ? Math.round((plan.weeklyMinutesTarget * 30) / 7) : plan.weeklyMinutesTarget;
    exercise = { minutes, target, percent: target ? Math.min(100, Math.round((minutes / target) * 100)) : 0, activeDays, sessions: logs.length };
  }

  return { period, from, to, readings: current, previous, trends, riskHistory: assessments.reverse(), exercise };
}

module.exports = { summary };
