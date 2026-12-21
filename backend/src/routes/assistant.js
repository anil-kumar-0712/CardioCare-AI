const express = require("express");
const fs = require("fs/promises");
const { z } = require("zod");
const ChatHistory = require("../models/ChatHistory");
const MedicalRecord = require("../models/MedicalRecord");
const { validate } = require("../middleware/validate");
const { aiLimiter } = require("../middleware/rateLimits");
const { notFound, AppError } = require("../utils/AppError");
const { answer } = require("../services/rag");
const { generate } = require("../services/gemini");
const { buildUserContext } = require("../services/userContext");
const { filePath } = require("./records");

const router = express.Router();
const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

router.post(
  "/chat",
  aiLimiter,
  validate({ body: z.object({ message: z.string().trim().min(1).max(2000), conversationId: z.string().regex(/^[a-f\d]{24}$/i).optional() }) }),
  async (req, res) => {
    const { message, conversationId } = req.body;
    let convo = conversationId ? await ChatHistory.findOne({ _id: conversationId, userId: req.userId }) : null;
    if (conversationId && !convo) throw notFound("Conversation");
    if (!convo) convo = new ChatHistory({ userId: req.userId, title: message.slice(0, 60), messages: [] });

    const result = await answer({ userId: req.userId, message, history: convo.messages });
    convo.messages.push({ role: "user", content: message });
    convo.messages.push({ role: "assistant", content: result.reply, sources: result.sources, urgent: result.urgent });
    await convo.save();
    res.json({ conversationId: convo._id, reply: result.reply, sources: result.sources, urgent: result.urgent });
  }
);

router.get("/conversations", async (req, res) => {
  const list = await ChatHistory.find({ userId: req.userId }).sort({ updatedAt: -1 }).select("title updatedAt").limit(50);
  res.json({ conversations: list });
});

router.get("/conversations/:id", validate({ params: idParam }), async (req, res) => {
  const c = await ChatHistory.findOne({ _id: req.params.id, userId: req.userId });
  if (!c) throw notFound("Conversation");
  res.json({ conversation: c });
});

router.delete("/conversations/:id", validate({ params: idParam }), async (req, res) => {
  const c = await ChatHistory.findOneAndDelete({ _id: req.params.id, userId: req.userId });
  if (!c) throw notFound("Conversation");
  res.json({ message: "Deleted" });
});

// Explain an uploaded report (PDF or image) in plain language, personalised with the user's context.
router.post("/explain-report", aiLimiter, validate({ body: z.object({ recordId: z.string().regex(/^[a-f\d]{24}$/i) }) }), async (req, res) => {
  const rec = await MedicalRecord.findOne({ _id: req.body.recordId, userId: req.userId, kind: "report" });
  if (!rec) throw notFound("Report");
  if (rec.file.size > 8 * 1024 * 1024) throw new AppError(400, "File too large to explain (max 8 MB)", "FILE_TOO_LARGE");
  const data = (await fs.readFile(filePath(rec))).toString("base64");
  const context = await buildUserContext(req.userId);
  const explanation = await generate({
    system:
      "You explain medical reports to patients in simple English. List each test/finding, what it measures, the value, and whether the report marks it normal or abnormal (use the report's own reference ranges). Explain medical terms. Do not diagnose or recommend medication changes. End with 3 questions the patient could ask their doctor. If the document is unreadable or not a medical report, say so.",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: rec.file.mimeType, data } },
          { text: `Report title: ${rec.title} (${rec.reportType}).\nPatient context:\n${context}\n\nPlease explain this report.` },
        ],
      },
    ],
  });
  res.json({ explanation, disclaimer: "AI explanation for understanding only. Your doctor's interpretation takes priority." });
});

module.exports = router;
