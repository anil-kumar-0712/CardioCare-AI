// Notifications, emergency and analytics routers.
const express = require("express");
const { z } = require("zod");
const env = require("../config/env");
const Notification = require("../models/Notification");
const User = require("../models/User");
const { validate } = require("../middleware/validate");
const { notFound } = require("../utils/AppError");
const { notify } = require("../services/notify");
const { summary } = require("../services/analytics");

const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

// ---------------- Notifications
const notifications = express.Router();
notifications.get("/", async (req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(100),
    Notification.countDocuments({ userId: req.userId, read: false }),
  ]);
  res.json({ notifications: items, unread });
});
notifications.patch("/read-all", async (req, res) => {
  await Notification.updateMany({ userId: req.userId, read: false }, { read: true });
  res.json({ message: "All marked as read" });
});
notifications.patch("/:id/read", validate({ params: idParam }), async (req, res) => {
  const n = await Notification.findOneAndUpdate({ _id: req.params.id, userId: req.userId }, { read: true }, { new: true });
  if (!n) throw notFound("Notification");
  res.json({ notification: n });
});
notifications.delete("/:id", validate({ params: idParam }), async (req, res) => {
  const n = await Notification.findOneAndDelete({ _id: req.params.id, userId: req.userId });
  if (!n) throw notFound("Notification");
  res.json({ message: "Deleted" });
});

// ---------------- Emergency
// Warning signs follow AHA / NHS guidance for heart attack, stroke (BE FAST) and heart failure.
const WARNING_SIGNS = [
  { title: "Heart attack", signs: ["Chest pain, pressure or tightness lasting more than a few minutes or coming back", "Pain spreading to the arm, jaw, neck, back or stomach", "Shortness of breath, cold sweat, nausea or light-headedness", "Women, older adults and people with diabetes may have milder or unusual symptoms such as tiredness or breathlessness"] },
  { title: "Stroke — BE FAST", signs: ["Balance loss", "Eyes: sudden vision loss", "Face drooping", "Arm or leg weakness", "Speech slurred or confused", "Time: call emergency services immediately"] },
  { title: "Other urgent signs", signs: ["Fainting or collapse", "Very fast, slow or irregular heartbeat with dizziness", "Severe breathlessness, especially when lying down, or sudden swelling of the legs", "Blood pressure above 180/120 with chest pain, breathlessness, weakness or vision change"] },
];

const emergency = express.Router();
emergency.get("/info", async (req, res) => {
  const user = await User.findById(req.userId);
  res.json({
    numbers: { emergency: env.emergencyNumber, ambulance: env.ambulanceNumber },
    contacts: user?.emergencyContacts || [],
    warningSigns: WARNING_SIGNS,
    firstAid: [
      "Call emergency services first. Do not drive yourself to hospital.",
      "Sit down, stay calm and loosen tight clothing.",
      "If you are not allergic and your doctor or the emergency operator advises it, chew one regular aspirin (300 mg).",
      "If the person is unresponsive and not breathing normally, start hands-only CPR: push hard and fast in the centre of the chest (100-120 per minute).",
    ],
  });
});
emergency.post(
  "/sos",
  validate({ body: z.object({ latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional() }) }),
  async (req, res) => {
    const { latitude, longitude } = req.body;
    const mapUrl = latitude != null && longitude != null ? `https://maps.google.com/?q=${latitude},${longitude}` : null;
    await notify(req.userId, { type: "sos", title: "SOS triggered", body: mapUrl ? `Location shared: ${mapUrl}` : "Location unavailable", data: { latitude, longitude, at: new Date() } });
    const user = await User.findById(req.userId);
    res.json({
      message: "SOS logged. The app will now open SMS and the dialler for your contacts.",
      mapUrl,
      smsText: `EMERGENCY: ${user.name} needs help${mapUrl ? `. Location: ${mapUrl}` : ""}. Sent from CardioCare AI.`,
      contacts: user.emergencyContacts,
      dial: env.ambulanceNumber,
    });
  }
);

// ---------------- Analytics
const analytics = express.Router();
analytics.get("/summary", validate({ query: z.object({ period: z.enum(["week", "month"]).default("week") }) }), async (req, res) => {
  res.json(await summary(req.userId, req.validQuery.period));
});

module.exports = { notifications, emergency, analytics, WARNING_SIGNS };
