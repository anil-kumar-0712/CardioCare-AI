const nodemailer = require("nodemailer");
const env = require("../config/env");
const { AppError } = require("../utils/AppError");

const hasWebhook = Boolean(env.mailWebhook.url) && env.nodeEnv !== "test";
let transporter = null;

if (hasWebhook) {
  console.log("Mail webhook ready: OTP emails will be sent over HTTPS");
} else if (env.smtp.host && env.nodeEnv !== "test") {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
  });
  transporter
    .verify()
    .then(() => console.log(`SMTP ready: OTP emails will be sent from ${env.smtp.user || env.smtp.host}`))
    .catch((e) => console.error(`SMTP login failed: ${e.message}`));
} else if (env.nodeEnv !== "test") {
  console.log("SMTP not configured: OTP codes will be printed here as [DEV MAIL] lines");
}

const SUBJECT = { verify: "Verify your CardioCare AI account", reset: "Reset your CardioCare AI password" };

function buildHtml(code) {
  return `<div style="font-family:Arial,sans-serif;max-width:420px">
      <h2 style="color:#E11D48">CardioCare AI</h2>
      <p>Your verification code is:</p>
      <p style="font-size:30px;letter-spacing:6px;font-weight:bold">${code}</p>
      <p style="color:#666">It expires in 10 minutes. If you did not request it, you can ignore this email.</p></div>`;
}

async function sendViaWebhook(to, subject, text, html) {
  let res;
  try {
    res = await fetch(env.mailWebhook.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: env.mailWebhook.secret, to, subject, text, html, from: env.smtp.from }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error("Mail webhook network error:", err.message);
    throw new AppError(502, "Failed to reach email service. Check MAIL_WEBHOOK_URL.", "MAIL_SEND_FAILED");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    console.error("Mail webhook error:", res.status, data.error || "");
    throw new AppError(502, "Email service rejected the request. Check MAIL_WEBHOOK_URL and MAIL_WEBHOOK_SECRET.", "MAIL_SEND_FAILED");
  }
}

async function sendOtp(to, code, purpose) {
  const subject = SUBJECT[purpose];
  const text = `Your CardioCare AI code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`;
  const html = buildHtml(code);

  if (hasWebhook) {
    await sendViaWebhook(to, subject, text, html);
    return;
  }
  if (!transporter) {
    // Development/test without SMTP: print to the server console only (never returned by the API).
    console.log(`[DEV MAIL] ${subject} -> ${to}: ${code}`);
    return;
  }
  try {
    await transporter.sendMail({ from: env.smtp.from, to, subject, text, html });
  } catch (err) {
    console.error("SMTP send error:", err.message);
    const hint =
      err.code === "EAUTH"
        ? "Email login failed (535). Update SMTP_USER and a valid 16-character Gmail App Password in backend/.env."
        : "Failed to send OTP email. Check SMTP settings in backend/.env.";
    throw new AppError(502, hint, "MAIL_SEND_FAILED");
  }
}

module.exports = { sendOtp };
