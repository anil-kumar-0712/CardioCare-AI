// End-to-end API test against a separate "<db>_test" database. Requires the ML service on ML_SERVICE_URL.
// Run: npm test
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
process.env.NODE_ENV = "test";
process.env.MONGO_URI = process.env.MONGO_URI.replace(/\/([A-Za-z0-9_-]+)(\?|$)/, "/$1_test$2");
process.env.UPLOAD_DIR = "uploads_test";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const mongoose = require("mongoose");
const request = require("supertest");
const env = require("../src/config/env");
const app = require("../src/app");

// Capture OTPs printed by the dev mailer.
const otps = {};
const origLog = console.log;
console.log = (...a) => {
  const m = String(a[0]).match(/^\[DEV MAIL\] .* -> (\S+): (\d{6})$/);
  if (m) otps[m[1]] = m[2];
  else origLog(...a);
};

const api = request(app);
const A = { name: "Test User A", email: "a.test@example.com", password: "Passw0rd!" };
const B = { name: "Test User B", email: "b.test@example.com", password: "Passw0rd!" };
let tokA, tokB, refreshA, readingId, reportId;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

async function signup(u) {
  await api.post("/api/auth/register").send(u).expect(201);
  const r = await api.post("/api/auth/verify-email").send({ email: u.email, otp: otps[u.email] }).expect(200);
  return r.body;
}

before(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await mongoose.connection.dropDatabase();
});

after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  fs.rmSync(env.uploadDir, { recursive: true, force: true });
  console.log = origLog;
});

test("register, OTP verify, login, refresh", async () => {
  const s = await signup(A);
  assert.ok(s.accessToken && s.refreshToken);
  assert.equal(s.user.passwordHash, undefined);
  await api.post("/api/auth/register").send(A).expect(409);
  await api.post("/api/auth/login").send({ email: A.email, password: "wrong-pass1" }).expect(401);
  const login = await api.post("/api/auth/login").send({ email: A.email, password: A.password }).expect(200);
  tokA = login.body.accessToken;
  refreshA = login.body.refreshToken;
  const ref = await api.post("/api/auth/refresh").send({ refreshToken: refreshA }).expect(200);
  await api.post("/api/auth/refresh").send({ refreshToken: refreshA }).expect(401); // rotated: old token is dead
  refreshA = ref.body.refreshToken;
  tokB = (await signup(B)).accessToken;
});

test("unverified login is blocked and weak passwords rejected", async () => {
  await api.post("/api/auth/register").send({ name: "Weak", email: "w@example.com", password: "short" }).expect(400);
  await api.post("/api/auth/register").send({ name: "Unv", email: "u@example.com", password: "Passw0rd1" }).expect(201);
  const r = await api.post("/api/auth/login").send({ email: "u@example.com", password: "Passw0rd1" }).expect(403);
  assert.equal(r.body.error.code, "EMAIL_NOT_VERIFIED");
});

test("protected routes need a token", async () => {
  await api.get("/api/profile").expect(401);
  await api.get("/api/profile").set(auth("garbage")).expect(401);
});

test("health profile with BMI and age", async () => {
  await api.get("/api/profile").set(auth(tokA)).expect(404);
  await api.put("/api/profile").set(auth(tokA)).send({ dateOfBirth: "1970-01-01", gender: "male", heightCm: 170, weightKg: 200 }).expect(400);
  const r = await api.put("/api/profile").set(auth(tokA)).send({
    dateOfBirth: "1968-05-10", gender: "male", heightCm: 170, weightKg: 82, systolicBp: 142, diastolicBp: 92,
    totalCholesterol: 236, fastingGlucose: 112, smoking: "current", alcohol: "occasional", familyHistory: true,
    activityLevel: "sedentary", dietPreference: "vegetarian", medicalRestrictions: ["diabetes"],
  }).expect(200);
  assert.equal(r.body.profile.bmi, 28.4);
  assert.ok(r.body.profile.age >= 58);
});

test("readings: add, flag, list, user isolation", async () => {
  const r = await api.post("/api/readings").set(auth(tokA)).send({ type: "blood_pressure", systolic: 185, diastolic: 121 }).expect(201);
  assert.equal(r.body.status.level, "critical");
  readingId = r.body.reading._id;
  await api.post("/api/readings").set(auth(tokA)).send({ type: "blood_pressure", systolic: 80, diastolic: 90 }).expect(400);
  await api.post("/api/readings").set(auth(tokA)).send({ type: "heart_rate", bpm: 78 }).expect(201);
  await api.post("/api/readings").set(auth(tokA)).send({ type: "blood_glucose", glucose: 110, glucoseContext: "fasting" }).expect(201);
  const list = await api.get("/api/readings?type=blood_pressure").set(auth(tokA)).expect(200);
  assert.equal(list.body.readings.length, 1);
  // B cannot see or delete A's reading
  assert.equal((await api.get("/api/readings").set(auth(tokB)).expect(200)).body.readings.length, 0);
  await api.delete(`/api/readings/${readingId}`).set(auth(tokB)).expect(404);
});

test("risk assessment via ML service", async () => {
  const pre = await api.get("/api/risk/prefill").set(auth(tokA)).expect(200);
  assert.equal(pre.body.prefill.resting_bp, 142);
  await api.post("/api/risk/assess").set(auth(tokA)).send({ age: 10, sex: "male", chest_pain_type: "asymptomatic", resting_bp: 140 }).expect(400);
  const r = await api.post("/api/risk/assess").set(auth(tokA)).send({
    age: 58, sex: "male", chest_pain_type: "asymptomatic", resting_bp: 142, cholesterol: 236,
    max_heart_rate: 118, exercise_angina: true, st_depression: 1.8,
  }).expect(201);
  const a = r.body.assessment;
  assert.ok(a.probability >= 0 && a.probability <= 1);
  assert.ok(["low", "moderate", "high"].includes(a.riskCategory));
  assert.ok(a.contributingFactors.length > 0);
  assert.equal((await api.get("/api/risk/history").set(auth(tokA))).body.assessments.length, 1);
  await api.get(`/api/risk/${a._id}`).set(auth(tokB)).expect(404);
});

test("diet and exercise plans are personalised", async () => {
  await api.post("/api/plans/diet/generate").set(auth(tokB)).expect(400); // B has no profile
  const d = await api.post("/api/plans/diet/generate").set(auth(tokA)).expect(201);
  assert.equal(d.body.plan.sodiumLimitMg, 1500); // BP 142/92
  assert.ok(d.body.plan.basis.reasons.some((x) => x.includes("BMI")));
  const e = await api.post("/api/plans/exercise/generate").set(auth(tokA)).expect(201);
  assert.ok(["gentle", "beginner"].includes(e.body.plan.level)); // sedentary
  await api.post("/api/plans/exercise/log").set(auth(tokA)).send({ activity: "Brisk walking", durationMin: 25, steps: 3200 }).expect(201);
});

test("reminders CRUD", async () => {
  await api.post("/api/reminders").set(auth(tokA)).send({ type: "medication", title: "BP tablet", times: ["08:00"] }).expect(400);
  const r = await api.post("/api/reminders").set(auth(tokA)).send({ type: "medication", title: "BP tablet", times: ["08:00", "20:00"], medication: { name: "Amlodipine", dose: "5 mg" } }).expect(201);
  const t = await api.patch(`/api/reminders/${r.body.reminder._id}/toggle`).set(auth(tokA)).expect(200);
  assert.equal(t.body.reminder.active, false);
  await api.delete(`/api/reminders/${r.body.reminder._id}`).set(auth(tokB)).expect(404);
});

test("conditions keep severity only when doctor-confirmed", async () => {
  const self = await api.post("/api/records/conditions").set(auth(tokA)).send({ conditionName: "Hypertension", clinicianSeverity: "severe" }).expect(201);
  assert.equal(self.body.condition.clinicianSeverity, "not_specified");
  const doc = await api.post("/api/records/conditions").set(auth(tokA)).send({ conditionName: "Type 2 diabetes", doctorConfirmed: true, clinicianSeverity: "moderate", diagnosedBy: "Dr. Rao" }).expect(201);
  assert.equal(doc.body.condition.clinicianSeverity, "moderate");
});

test("report upload, share link, revoke", async () => {
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
  await api.post("/api/records/files").set(auth(tokA)).field("title", "Bad").attach("file", Buffer.from("x"), { filename: "a.exe", contentType: "application/octet-stream" }).expect(400);
  const up = await api.post("/api/records/files").set(auth(tokA)).field("title", "Lipid profile").field("reportType", "lab").attach("file", pdf, { filename: "lipid.pdf", contentType: "application/pdf" }).expect(201);
  reportId = up.body.report._id;
  assert.equal(up.body.report.file.storedName, undefined);
  await api.get(`/api/records/files/${reportId}/download`).set(auth(tokA)).expect(200);
  await api.get(`/api/records/files/${reportId}/download`).set(auth(tokB)).expect(404);
  const sh = await api.post(`/api/records/files/${reportId}/share`).set(auth(tokA)).send({ hours: 2 }).expect(201);
  const sharePath = new URL(sh.body.url).pathname;
  await api.get(sharePath).expect(200).expect("Content-Type", /pdf/);
  await api.delete(`/api/records/files/${reportId}/share/${sh.body.linkId}`).set(auth(tokA)).expect(200);
  await api.get(sharePath).expect(404);
});

test("emergency, notifications, analytics", async () => {
  await api.patch("/api/auth/me").set(auth(tokA)).send({ emergencyContacts: [{ name: "Wife", phone: "+91 98765 43210", relation: "spouse" }] }).expect(200);
  const info = await api.get("/api/emergency/info").set(auth(tokA)).expect(200);
  assert.equal(info.body.contacts.length, 1);
  const sos = await api.post("/api/emergency/sos").set(auth(tokA)).send({ latitude: 17.68, longitude: 83.21 }).expect(200);
  assert.match(sos.body.smsText, /maps\.google\.com/);
  const n = await api.get("/api/notifications").set(auth(tokA)).expect(200);
  assert.ok(n.body.unread >= 3); // critical reading + plans + SOS (+ maybe high risk)
  assert.equal((await api.get("/api/notifications").set(auth(tokB))).body.notifications.length, 0);
  const s = await api.get("/api/analytics/summary?period=week").set(auth(tokA)).expect(200);
  assert.equal(s.body.readings.blood_pressure.count, 1);
  assert.equal(s.body.exercise.minutes, 25);
  assert.equal(s.body.riskHistory.length, 1);
});

test("forgot and reset password, then delete account", async () => {
  await api.post("/api/auth/forgot-password").send({ email: "nobody@example.com" }).expect(200);
  await api.post("/api/auth/forgot-password").send({ email: A.email }).expect(200);
  await api.post("/api/auth/reset-password").send({ email: A.email, otp: "000000", newPassword: "NewPassw0rd" }).expect(400);
  await api.post("/api/auth/reset-password").send({ email: A.email, otp: otps[A.email], newPassword: "NewPassw0rd" }).expect(200);
  await api.post("/api/auth/refresh").send({ refreshToken: refreshA }).expect(401); // sessions revoked
  const login = await api.post("/api/auth/login").send({ email: A.email, password: "NewPassw0rd" }).expect(200);
  await api.delete("/api/auth/me").set(auth(login.body.accessToken)).send({ password: "NewPassw0rd" }).expect(200);
  const left = await mongoose.connection.db.collection("healthreadings").countDocuments();
  assert.equal(left, 0);
});
