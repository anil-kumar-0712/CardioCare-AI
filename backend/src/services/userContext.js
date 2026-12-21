const HealthProfile = require("../models/HealthProfile");
const HealthReading = require("../models/HealthReading");
const RiskAssessment = require("../models/RiskAssessment");
const MedicalRecord = require("../models/MedicalRecord");
const { DietPlan, ExercisePlan } = require("../models/Plans");

// Builds a compact, factual summary of the user's own data for personalising AI answers.
// Only this user's records are read (scoped by userId).
async function buildUserContext(userId) {
  const [profile, risk, conditions, diet, exercise, latest] = await Promise.all([
    HealthProfile.findOne({ userId }),
    RiskAssessment.findOne({ userId }).sort({ createdAt: -1 }).lean(),
    MedicalRecord.find({ userId, kind: "condition", status: { $ne: "resolved" } }).lean(),
    DietPlan.findOne({ userId, active: true }).select("calorieTarget sodiumLimitMg").lean(),
    ExercisePlan.findOne({ userId, active: true }).select("level weeklyMinutesTarget dailyStepGoal requiresDoctorClearance").lean(),
    Promise.all(
      HealthReading.TYPES.map((type) => HealthReading.findOne({ userId, type }).sort({ measuredAt: -1 }).lean())
    ),
  ]);

  const lines = [];
  if (profile) {
    const p = profile.toObject({ virtuals: true });
    lines.push(`Age ${p.age}, ${p.gender}, BMI ${p.bmi} (${p.heightCm} cm, ${p.weightKg} kg).`);
    if (p.systolicBp) lines.push(`Profile BP ${p.systolicBp}/${p.diastolicBp} mmHg.`);
    if (p.totalCholesterol) lines.push(`Total cholesterol ${p.totalCholesterol} mg/dL.`);
    if (p.fastingGlucose) lines.push(`Fasting glucose ${p.fastingGlucose} mg/dL.`);
    lines.push(`Smoking: ${p.smoking}. Alcohol: ${p.alcohol}. Activity: ${p.activityLevel}. Diet: ${p.dietPreference}. Family history of heart disease: ${p.familyHistory ? "yes" : "no"}.`);
    if (p.medicalRestrictions?.length) lines.push(`Doctor-noted restrictions: ${p.medicalRestrictions.join(", ")}.`);
    if (p.medications?.length) lines.push(`Medications: ${p.medications.map((m) => `${m.name} ${m.dose || ""}`.trim()).join(", ")}.`);
    if (p.allergies?.length) lines.push(`Food allergies: ${p.allergies.join(", ")}.`);
  } else {
    lines.push("No health profile saved yet.");
  }

  const fmt = (r) => {
    if (!r) return null;
    const d = new Date(r.measuredAt).toISOString().slice(0, 10);
    return {
      blood_pressure: `BP ${r.systolic}/${r.diastolic} (${d})`,
      heart_rate: `heart rate ${r.bpm} bpm (${d})`,
      weight: `weight ${r.weightKg} kg (${d})`,
      blood_glucose: `glucose ${r.glucose} mg/dL ${r.glucoseContext || ""} (${d})`,
    }[r.type];
  };
  const recent = latest.map(fmt).filter(Boolean);
  if (recent.length) lines.push(`Latest readings: ${recent.join("; ")}.`);

  if (risk) {
    const f = (risk.contributingFactors || []).slice(0, 3).map((x) => `${x.label} (${x.direction})`).join(", ");
    lines.push(`Latest model risk estimate: ${Math.round(risk.probability * 100)}% (${risk.riskCategory}) on ${new Date(risk.createdAt).toISOString().slice(0, 10)}${f ? `; main factors: ${f}` : ""}. This is an estimate, not a diagnosis.`);
  }
  if (conditions.length) {
    lines.push(`Conditions: ${conditions.map((c) => `${c.conditionName}${c.doctorConfirmed ? " (doctor-confirmed" : " (self-reported"}${c.clinicianSeverity !== "not_specified" ? `, severity per doctor: ${c.clinicianSeverity}` : ""})`).join("; ")}.`);
  }
  if (diet) lines.push(`Active diet plan: ${diet.calorieTarget} kcal/day, sodium under ${diet.sodiumLimitMg} mg.`);
  if (exercise) lines.push(`Active exercise plan: ${exercise.level}, ${exercise.weeklyMinutesTarget} min/week, ${exercise.dailyStepGoal} steps/day${exercise.requiresDoctorClearance ? ", needs doctor clearance" : ""}.`);

  return lines.join("\n");
}

module.exports = { buildUserContext };
