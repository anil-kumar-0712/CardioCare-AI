const express = require("express");
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const User = require("../models/User");
const { validate } = require("../middleware/validate");
const { requireAuth } = require("../middleware/auth");
const { authLimiter, otpLimiter } = require("../middleware/rateLimits");
const { AppError } = require("../utils/AppError");
const { sha256, signAccess, newRefresh, newOtp } = require("../services/tokens");
const { sendOtp } = require("../services/mailer");
const { purgeUser } = require("../services/purge");

const router = express.Router();

const email = z.string().trim().toLowerCase().email("Enter a valid email");
const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72)
  .regex(/[A-Za-z]/, "Password needs a letter")
  .regex(/[0-9]/, "Password needs a number");
const otp = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");

async function issueTokens(user) {
  const refresh = newRefresh();
  const now = new Date();
  await User.updateOne(
    { _id: user._id },
    { $push: { refreshTokens: { $each: [{ hash: refresh.hash, expiresAt: refresh.expiresAt }], $slice: -5 } }, $set: { lastLoginAt: now } }
  );
  await User.updateOne({ _id: user._id }, { $pull: { refreshTokens: { expiresAt: { $lt: now } } } });
  return { accessToken: signAccess(user._id), refreshToken: refresh.token, user };
}

async function startOtp(user, purpose) {
  const { code, record } = await newOtp(purpose);
  await User.updateOne({ _id: user._id }, { $set: { otp: record } });
  await sendOtp(user.email, code, purpose);
}

async function checkOtp(emailAddr, code, purpose) {
  const user = await User.findOne({ email: emailAddr }).select("+otp");
  const o = user?.otp;
  if (!user || !o?.hash || o.purpose !== purpose) throw new AppError(400, "Invalid or expired code", "OTP_INVALID");
  if (o.expiresAt < new Date()) throw new AppError(400, "Code expired. Request a new one.", "OTP_EXPIRED");
  if (o.attempts >= 5) throw new AppError(429, "Too many wrong attempts. Request a new code.", "OTP_LOCKED");
  if (!(await bcrypt.compare(code, o.hash))) {
    await User.updateOne({ _id: user._id }, { $inc: { "otp.attempts": 1 } });
    throw new AppError(400, "Incorrect code", "OTP_INVALID");
  }
  await User.updateOne({ _id: user._id }, { $unset: { otp: 1 } });
  return user;
}

// ---- Register -> email OTP
router.post(
  "/register",
  authLimiter,
  validate({ body: z.object({ name: z.string().trim().min(2).max(80), email, password, phone: z.string().trim().regex(/^\+?[0-9\s-]{7,15}$/).optional() }) }),
  async (req, res) => {
    const { name, password: pw, phone } = req.body;
    const existing = await User.findOne({ email: req.body.email });
    if (existing?.isVerified) throw new AppError(409, "An account with this email already exists", "EMAIL_TAKEN");
    const passwordHash = await bcrypt.hash(pw, 12);
    const user = existing
      ? await User.findByIdAndUpdate(existing._id, { name, phone, passwordHash }, { new: true })
      : await User.create({ name, email: req.body.email, phone, passwordHash });
    await startOtp(user, "verify");
    res.status(201).json({ message: "Account created. Enter the code sent to your email.", email: user.email });
  }
);

router.post("/verify-email", authLimiter, validate({ body: z.object({ email, otp }) }), async (req, res) => {
  const user = await checkOtp(req.body.email, req.body.otp, "verify");
  user.isVerified = true;
  await user.save();
  res.json(await issueTokens(user));
});

router.post(
  "/resend-otp",
  otpLimiter,
  validate({ body: z.object({ email, purpose: z.enum(["verify", "reset"]) }) }),
  async (req, res) => {
    const user = await User.findOne({ email: req.body.email });
    if (user && (req.body.purpose === "reset" ? user.isVerified : !user.isVerified)) await startOtp(user, req.body.purpose);
    res.json({ message: "If the account exists, a new code has been sent." });
  }
);

// ---- Login
router.post("/login", authLimiter, validate({ body: z.object({ email, password: z.string().min(1) }) }), async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select("+passwordHash");
  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) {
    throw new AppError(401, "Incorrect email or password", "BAD_CREDENTIALS");
  }
  if (!user.isVerified) {
    await startOtp(user, "verify");
    throw new AppError(403, "Please verify your email. We sent you a new code.", "EMAIL_NOT_VERIFIED");
  }
  user.passwordHash = undefined;
  res.json(await issueTokens(user));
});

// ---- Refresh (rotating) & logout
router.post("/refresh", validate({ body: z.object({ refreshToken: z.string().min(20) }) }), async (req, res) => {
  const hash = sha256(req.body.refreshToken);
  const user = await User.findOneAndUpdate(
    { refreshTokens: { $elemMatch: { hash, expiresAt: { $gt: new Date() } } } },
    { $pull: { refreshTokens: { hash } } },
    { new: true }
  );
  if (!user) throw new AppError(401, "Session expired. Please log in again.", "REFRESH_INVALID");
  res.json(await issueTokens(user));
});

router.post("/logout", validate({ body: z.object({ refreshToken: z.string().min(20) }) }), async (req, res) => {
  await User.updateOne({ refreshTokens: { $elemMatch: { hash: sha256(req.body.refreshToken) } } }, { $pull: { refreshTokens: { hash: sha256(req.body.refreshToken) } } });
  res.json({ message: "Logged out" });
});

// ---- Password recovery
router.post("/forgot-password", otpLimiter, validate({ body: z.object({ email }) }), async (req, res) => {
  const user = await User.findOne({ email: req.body.email, isVerified: true });
  if (user) await startOtp(user, "reset");
  res.json({ message: "If the account exists, a reset code has been sent." }); // no account enumeration
});

router.post("/reset-password", authLimiter, validate({ body: z.object({ email, otp, newPassword: password }) }), async (req, res) => {
  const user = await checkOtp(req.body.email, req.body.otp, "reset");
  await User.updateOne({ _id: user._id }, { passwordHash: await bcrypt.hash(req.body.newPassword, 12), refreshTokens: [] }); // sign out everywhere
  res.json({ message: "Password updated. Please log in." });
});

// ---- Current user
router.get("/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new AppError(404, "User not found", "NOT_FOUND");
  res.json({ user });
});

const contact = z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^\+?[0-9\s-]{7,15}$/, "Invalid phone"), relation: z.string().trim().max(40).optional() });
router.patch(
  "/me",
  requireAuth,
  validate({
    body: z.object({
      name: z.string().trim().min(2).max(80).optional(),
      phone: z.string().trim().regex(/^\+?[0-9\s-]{7,15}$/).optional(),
      emergencyContacts: z.array(contact).max(5).optional(),
      settings: z.object({ notifications: z.boolean().optional(), units: z.enum(["metric", "imperial"]).optional() }).optional(),
      pushToken: z.string().max(300).optional(),
    }),
  }),
  async (req, res) => {
    const update = { ...req.body };
    if (update.settings) {
      for (const [k, v] of Object.entries(update.settings)) update[`settings.${k}`] = v;
      delete update.settings;
    }
    const user = await User.findByIdAndUpdate(req.userId, { $set: update }, { new: true, runValidators: true });
    res.json({ user });
  }
);

router.post("/change-password", requireAuth, validate({ body: z.object({ currentPassword: z.string().min(1), newPassword: password }) }), async (req, res) => {
  const user = await User.findById(req.userId).select("+passwordHash");
  if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw new AppError(400, "Current password is incorrect", "BAD_PASSWORD");
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
  await user.save();
  res.json({ message: "Password changed" });
});

// Privacy: delete the account and every record that belongs to it.
router.delete("/me", requireAuth, validate({ body: z.object({ password: z.string().min(1) }) }), async (req, res) => {
  const user = await User.findById(req.userId).select("+passwordHash");
  if (!(await bcrypt.compare(req.body.password, user.passwordHash))) throw new AppError(400, "Password is incorrect", "BAD_PASSWORD");
  await purgeUser(req.userId);
  res.json({ message: "Account and all data deleted" });
});

module.exports = router;
