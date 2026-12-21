const mongoose = require("mongoose");

// Two kinds of record:
//  - "condition": a diagnosis. Severity is ONLY what the treating clinician documented — the app never infers it.
//  - "report": an uploaded file (lab report, ECG, echo, prescription...) that can be shared with a doctor.
const medicalRecordSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: { type: String, enum: ["condition", "report"], required: true },

    // condition
    conditionName: { type: String, trim: true, maxlength: 120 },
    diagnosedOn: Date,
    diagnosedBy: { type: String, trim: true, maxlength: 120 }, // doctor / hospital
    doctorConfirmed: { type: Boolean, default: false },
    clinicianSeverity: { type: String, enum: ["mild", "moderate", "severe", "not_specified"], default: "not_specified" },
    severityNote: { type: String, maxlength: 300 }, // e.g. "NYHA class II", "EF 45%" as written by doctor
    status: { type: String, enum: ["active", "resolved", "monitoring"], default: "active" },

    // report
    title: { type: String, trim: true, maxlength: 120 },
    reportType: { type: String, enum: ["lab", "ecg", "echo", "stress_test", "imaging", "prescription", "discharge", "other"] },
    reportDate: Date,
    file: {
      storedName: String,
      originalName: String,
      mimeType: String,
      size: Number,
    },
    shareLinks: [
      {
        tokenHash: String,
        expiresAt: Date,
        revoked: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now },
      },
    ],

    notes: { type: String, maxlength: 1000 },
  },
  { timestamps: true }
);

medicalRecordSchema.pre("validate", function check(next) {
  if (this.kind === "condition" && !this.conditionName) this.invalidate("conditionName", "Condition name is required");
  if (this.kind === "report" && !this.title) this.invalidate("title", "Report title is required");
  next();
});

medicalRecordSchema.set("toJSON", {
  transform: (_d, r) => {
    if (r.file) delete r.file.storedName;
    if (r.shareLinks) r.shareLinks = r.shareLinks.map(({ tokenHash, ...rest }) => rest);
    delete r.__v;
    return r;
  },
});

module.exports = mongoose.model("MedicalRecord", medicalRecordSchema);
