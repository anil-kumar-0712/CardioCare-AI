const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const multer = require("multer");
const { z } = require("zod");
const env = require("../config/env");
const MedicalRecord = require("../models/MedicalRecord");
const { validate } = require("../middleware/validate");
const { AppError, notFound } = require("../utils/AppError");
const { sha256 } = require("../services/tokens");

const router = express.Router();
const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

// ---------------- Conditions (doctor-confirmed history & severity) ----------------
const conditionBody = z.object({
  conditionName: z.string().trim().min(2).max(120),
  diagnosedOn: z.coerce.date().max(new Date()).optional(),
  diagnosedBy: z.string().trim().max(120).optional(),
  doctorConfirmed: z.boolean().default(false),
  clinicianSeverity: z.enum(["mild", "moderate", "severe", "not_specified"]).default("not_specified"),
  severityNote: z.string().trim().max(300).optional(),
  status: z.enum(["active", "resolved", "monitoring"]).default("active"),
  notes: z.string().trim().max(1000).optional(),
});

router.get("/conditions", async (req, res) => {
  const conditions = await MedicalRecord.find({ userId: req.userId, kind: "condition" }).sort({ diagnosedOn: -1, createdAt: -1 });
  res.json({ conditions });
});

router.post("/conditions", validate({ body: conditionBody }), async (req, res) => {
  const body = { ...req.body };
  // Severity is only stored when it comes from a clinician.
  if (!body.doctorConfirmed) { body.clinicianSeverity = "not_specified"; delete body.severityNote; }
  const condition = await MedicalRecord.create({ ...body, kind: "condition", userId: req.userId });
  res.status(201).json({ condition });
});

router.put("/conditions/:id", validate({ params: idParam, body: conditionBody }), async (req, res) => {
  const body = { ...req.body };
  if (!body.doctorConfirmed) { body.clinicianSeverity = "not_specified"; body.severityNote = undefined; }
  const condition = await MedicalRecord.findOneAndUpdate({ _id: req.params.id, userId: req.userId, kind: "condition" }, body, { new: true, runValidators: true });
  if (!condition) throw notFound("Condition");
  res.json({ condition });
});

router.delete("/conditions/:id", validate({ params: idParam }), async (req, res) => {
  const c = await MedicalRecord.findOneAndDelete({ _id: req.params.id, userId: req.userId, kind: "condition" });
  if (!c) throw notFound("Condition");
  res.json({ message: "Deleted" });
});

// ---------------- Report files ----------------
const ALLOWED = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(env.uploadDir, String(req.userId));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + ALLOWED[file.mimetype]),
  }),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    ALLOWED[file.mimetype] ? cb(null, true) : cb(new AppError(400, "Only PDF, JPG, PNG or WEBP files are allowed", "BAD_FILE_TYPE")),
});

const reportBody = z.object({
  title: z.string().trim().min(2).max(120),
  reportType: z.enum(["lab", "ecg", "echo", "stress_test", "imaging", "prescription", "discharge", "other"]).default("other"),
  reportDate: z.coerce.date().max(new Date()).optional(),
  notes: z.string().trim().max(1000).optional(),
});

function filePath(record) {
  return path.join(env.uploadDir, String(record.userId), record.file.storedName);
}

router.get("/files", async (req, res) => {
  const reports = await MedicalRecord.find({ userId: req.userId, kind: "report" }).sort({ reportDate: -1, createdAt: -1 });
  res.json({ reports });
});

router.post("/files", upload.single("file"), async (req, res) => {
  if (!req.file) throw new AppError(400, "Attach a file in the 'file' field", "NO_FILE");
  const parsed = reportBody.safeParse(req.body);
  if (!parsed.success) {
    await fsp.rm(req.file.path, { force: true });
    throw new AppError(400, parsed.error.issues[0].message, "VALIDATION_ERROR");
  }
  const report = await MedicalRecord.create({
    ...parsed.data,
    kind: "report",
    userId: req.userId,
    file: { storedName: req.file.filename, originalName: req.file.originalname.slice(0, 200), mimeType: req.file.mimetype, size: req.file.size },
  });
  res.status(201).json({ report });
});

router.get("/files/:id/download", validate({ params: idParam }), async (req, res) => {
  const r = await MedicalRecord.findOne({ _id: req.params.id, userId: req.userId, kind: "report" });
  if (!r) throw notFound("Report");
  res.type(r.file.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(r.file.originalName)}"`);
  res.sendFile(filePath(r));
});

router.delete("/files/:id", validate({ params: idParam }), async (req, res) => {
  const r = await MedicalRecord.findOneAndDelete({ _id: req.params.id, userId: req.userId, kind: "report" });
  if (!r) throw notFound("Report");
  await fsp.rm(filePath(r), { force: true });
  res.json({ message: "Deleted" });
});

// Share with a doctor: expiring, revocable link (token is shown once; only its hash is stored).
router.post(
  "/files/:id/share",
  validate({ params: idParam, body: z.object({ hours: z.number().int().min(1).max(168).default(48) }) }),
  async (req, res) => {
    const r = await MedicalRecord.findOne({ _id: req.params.id, userId: req.userId, kind: "report" });
    if (!r) throw notFound("Report");
    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + req.body.hours * 3600e3);
    r.shareLinks.push({ tokenHash: sha256(token), expiresAt });
    await r.save();
    const link = r.shareLinks[r.shareLinks.length - 1];
    res.status(201).json({ url: `${env.publicBaseUrl}/share/${token}`, expiresAt, linkId: link._id });
  }
);

router.delete("/files/:id/share/:linkId", validate({ params: idParam.extend({ linkId: z.string().regex(/^[a-f\d]{24}$/i) }) }), async (req, res) => {
  const r = await MedicalRecord.findOneAndUpdate(
    { _id: req.params.id, userId: req.userId, "shareLinks._id": req.params.linkId },
    { $set: { "shareLinks.$.revoked": true } },
    { new: true }
  );
  if (!r) throw notFound("Share link");
  res.json({ message: "Link revoked" });
});

module.exports = router;
module.exports.filePath = filePath;
