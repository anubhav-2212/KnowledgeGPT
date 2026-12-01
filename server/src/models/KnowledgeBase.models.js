import mongoose from "mongoose";

const knowledgeBaseSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },

  name: {
    type: String,
    required: true
  },

  description: {
    type: String,
    default: ""
  },

  totalSources: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

knowledgeBaseSchema.index({ userId: 1, createdAt: -1 });

export const KnowledgeBase =
  mongoose.model(
    "KnowledgeBase",
    knowledgeBaseSchema
  );