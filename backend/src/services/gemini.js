const { GoogleGenAI } = require("@google/genai");
const env = require("../config/env");
const { AppError } = require("../utils/AppError");

let client = null;
function ai() {
  if (!env.gemini.apiKey) throw new AppError(503, "AI assistant is not configured (GEMINI_API_KEY missing)", "AI_NOT_CONFIGURED");
  if (!client) client = new GoogleGenAI({ apiKey: env.gemini.apiKey });
  return client;
}

const EMBED_DIM = 768;

async function embed(texts, taskType = "RETRIEVAL_DOCUMENT") {
  const res = await ai().models.embedContent({
    model: env.gemini.embedModel,
    contents: texts,
    config: { taskType, outputDimensionality: EMBED_DIM },
  });
  return res.embeddings.map((e) => normalize(e.values));
}

// Truncated (768-d) gemini-embedding-001 vectors must be L2-normalised.
function normalize(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

async function generate({ system, contents, temperature = 0.3 }) {
  try {
    const res = await ai().models.generateContent({
      model: env.gemini.chatModel,
      contents,
      config: { systemInstruction: system, temperature, maxOutputTokens: 1500 },
    });
    return res.text || "";
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error("Gemini error:", err.message);
    throw new AppError(502, "The AI assistant is temporarily unavailable. Please try again.", "AI_ERROR");
  }
}

module.exports = { embed, generate, EMBED_DIM };
