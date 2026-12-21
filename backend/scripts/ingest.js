// Builds the RAG knowledge base: splits knowledge/*.md into chunks, embeds them with Gemini
// and stores them in MongoDB (KnowledgeChunks). On Atlas it also creates the vector search index.
// Run: npm run ingest
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { connectDB } = require("../src/config/db");
const env = require("../src/config/env");
const KnowledgeChunk = require("../src/models/KnowledgeChunk");
const { embed, EMBED_DIM } = require("../src/services/gemini");

const DIR = path.join(__dirname, "..", "knowledge");
const MAX = 1200;

function parse(file) {
  const raw = fs.readFileSync(path.join(DIR, file), "utf8").replace(/\r\n/g, "\n");
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = Object.fromEntries((fm?.[1] || "").split("\n").map((l) => [l.split(":")[0].trim(), l.slice(l.indexOf(":") + 1).trim()]));
  const body = fm ? raw.slice(fm[0].length) : raw;
  const chunks = [];
  for (const part of body.split(/^## /m).filter((p) => p.trim())) {
    const [heading, ...rest] = part.split("\n");
    let text = rest.join("\n").trim();
    while (text.length) {
      let cut = text.length <= MAX ? text.length : text.lastIndexOf("\n", MAX);
      if (cut < MAX / 2) cut = MAX;
      chunks.push({ section: heading.trim(), text: text.slice(0, cut).trim() });
      text = text.slice(cut).trim();
    }
  }
  return { meta, chunks };
}

async function ensureIndex() {
  const coll = mongoose.connection.db.collection(KnowledgeChunk.collection.name);
  try {
    const existing = await coll.listSearchIndexes(env.gemini.vectorIndex).toArray();
    if (existing.length) return console.log(`Vector index "${env.gemini.vectorIndex}" already exists`);
    await coll.createSearchIndex({
      name: env.gemini.vectorIndex,
      type: "vectorSearch",
      definition: { fields: [{ type: "vector", path: "embedding", numDimensions: EMBED_DIM, similarity: "cosine" }] },
    });
    console.log(`Created Atlas vector index "${env.gemini.vectorIndex}" (takes ~1 minute to become ready)`);
  } catch (err) {
    console.log(`Atlas Vector Search not available (${err.codeName || err.message}). The app will use in-process search instead.`);
  }
}

(async () => {
  await connectDB(env.mongoUri);
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".md")).sort();
  let total = 0;
  for (const file of files) {
    const { meta, chunks } = parse(file);
    const vectors = await embed(chunks.map((c) => `${meta.title} — ${c.section}\n${c.text}`));
    await KnowledgeChunk.deleteMany({ source: file });
    await KnowledgeChunk.insertMany(
      chunks.map((c, i) => ({ source: file, title: meta.title, url: meta.url, section: c.section, text: c.text, chunkIndex: i, embedding: vectors[i] }))
    );
    total += chunks.length;
    console.log(`${file}: ${chunks.length} chunks`);
  }
  console.log(`Ingested ${total} chunks from ${files.length} files`);
  await ensureIndex();
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
