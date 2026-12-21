/**
 * Rule-based exercise planner. Targets follow WHO 2020 physical-activity guidelines
 * (150-300 min/week moderate activity + muscle strengthening on 2 days) and AHA advice to
 * start slowly. Medical restrictions switch to a gentle plan that needs doctor clearance.
 */

const STEP_GOAL = { sedentary: 4000, light: 6000, moderate: 8000, active: 10000 };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function buildExercisePlan(profile, latestRisk) {
  const p = profile;
  const r = new Set(p.medicalRestrictions || []);
  const precautions = [
    "Stop and rest if you feel chest pain, severe breathlessness, dizziness or an irregular heartbeat. If chest pain lasts more than a few minutes, call emergency services.",
    "Warm up for 5 minutes and cool down for 5 minutes every session.",
    "You should be able to talk, but not sing, during moderate activity (the talk test).",
  ];
  const reasons = [];

  let level = "standard";
  let requiresDoctorClearance = false;
  if (r.has("recent_heart_event") || r.has("uncontrolled_bp") || latestRisk?.riskCategory === "high") {
    level = "gentle";
    requiresDoctorClearance = true;
    reasons.push("Because of a recent heart event, uncontrolled BP or a high risk estimate, this is a gentle walking plan. Get your doctor's clearance (and ask about cardiac rehabilitation) before increasing it.");
  } else if (p.activityLevel === "sedentary" || (p.age ?? 0) >= 65 || p.bmi >= 30) {
    level = "beginner";
    reasons.push("You are starting from low activity, are 65 or older, or have a BMI of 30 or more, so the plan builds up gradually towards 150 min a week.");
  } else {
    reasons.push("Standard plan: 150+ min a week of moderate activity plus 2 strength days (WHO guideline).");
  }

  const cardio = r.has("joint_problems") ? "Stationary cycling or swimming (joint-friendly)" : "Brisk walking";
  const minutes = { gentle: 15, beginner: 20, standard: 30 }[level];
  const weeklyMinutesTarget = { gentle: 75, beginner: 100, standard: 150 }[level];

  const sessions = DAYS.map((day, i) => {
    if (day === "Sun") return { day, activity: "Rest or easy stroll", durationMin: 0, intensity: "rest", note: "Light stretching is fine." };
    const strengthDay = level !== "gentle" && (day === "Tue" || day === "Fri");
    if (strengthDay) {
      return {
        day,
        activity: r.has("joint_problems") ? "Chair exercises + resistance band" : "Body-weight strength (wall push-ups, chair squats, step-ups)",
        durationMin: 20,
        intensity: "moderate",
        note: "2 sets of 10-12 reps. Breathe out on effort and never hold your breath.",
      };
    }
    return {
      day,
      activity: cardio,
      durationMin: level === "gentle" && i < 2 ? 10 : minutes,
      intensity: level === "gentle" ? "light" : "moderate",
      note: r.has("diabetes") ? "Best done 15-30 min after a meal. Check your sugar if you take insulin." : "",
    };
  });

  if (r.has("diabetes")) precautions.push("Carry a sugar source. Check your feet daily and wear proper footwear.");
  if (r.has("breathing_problems")) precautions.push("Keep your inhaler with you and avoid exercising in very cold or polluted air.");
  if (r.has("pregnancy")) precautions.push("Follow your obstetrician's advice. Avoid lying flat on your back after the first trimester.");
  if (p.smoking === "current") reasons.push("Smoking reduces exercise capacity. Quitting will make activity easier.");

  return {
    level,
    weeklyMinutesTarget,
    dailyStepGoal: requiresDoctorClearance ? Math.min(STEP_GOAL[p.activityLevel] || 5000, 5000) : STEP_GOAL[p.activityLevel] || 6000,
    requiresDoctorClearance,
    basis: { reasons, restrictions: [...r], activityLevel: p.activityLevel, age: p.age, bmi: p.bmi },
    sessions,
    precautions,
  };
}

module.exports = { buildExercisePlan };
