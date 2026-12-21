// Public, unauthenticated route used by a doctor who received a share link.
const express = require("express");
const MedicalRecord = require("../models/MedicalRecord");
const { sha256 } = require("../services/tokens");
const { filePath } = require("./records");

const router = express.Router();

router.get("/:token", async (req, res) => {
  const token = String(req.params.token || "");
  const record = /^[A-Za-z0-9_-]{20,64}$/.test(token)
    ? await MedicalRecord.findOne({ kind: "report", shareLinks: { $elemMatch: { tokenHash: sha256(token), revoked: false, expiresAt: { $gt: new Date() } } } })
    : null;
  if (!record) return res.status(404).type("text/plain").send("This link is invalid, expired or has been revoked.");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.type(record.file.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(record.file.originalName)}"`);
  res.sendFile(filePath(record));
});

module.exports = router;
