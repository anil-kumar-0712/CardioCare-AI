const fs = require("fs/promises");
const path = require("path");
const env = require("../config/env");
const User = require("../models/User");
const HealthProfile = require("../models/HealthProfile");
const HealthReading = require("../models/HealthReading");
const RiskAssessment = require("../models/RiskAssessment");
const MedicalRecord = require("../models/MedicalRecord");
const Reminder = require("../models/Reminder");
const Notification = require("../models/Notification");
const ChatHistory = require("../models/ChatHistory");
const { DietPlan, ExercisePlan } = require("../models/Plans");

// Removes every document and uploaded file belonging to a user.
async function purgeUser(userId) {
  const models = [HealthProfile, HealthReading, RiskAssessment, MedicalRecord, Reminder, Notification, ChatHistory, DietPlan, ExercisePlan];
  await Promise.all(models.map((M) => M.deleteMany({ userId })));
  await fs.rm(path.join(env.uploadDir, String(userId)), { recursive: true, force: true });
  await User.deleteOne({ _id: userId });
}

module.exports = { purgeUser };
