const mongoose = require("mongoose");

// RAG knowledge base: curated heart-health articles split into chunks with Gemini embeddings.
const knowledgeChunkSchema = new mongoose.Schema(
  {
    source: { type: String, required: true }, // file name
    title: String,
    section: String,
    url: String, // original authoritative source
    text: { type: String, required: true },
    chunkIndex: Number,
    embedding: { type: [Number], select: false },
  },
  { timestamps: true }
);

knowledgeChunkSchema.index({ source: 1, chunkIndex: 1 }, { unique: true });
module.exports = mongoose.model("KnowledgeChunk", knowledgeChunkSchema);
