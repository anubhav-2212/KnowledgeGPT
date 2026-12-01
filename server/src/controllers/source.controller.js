import fs from 'fs';
import Source from '../models/Source.models.js';
import { KnowledgeBase } from '../models/KnowledgeBase.models.js';
import { extractPdfText } from '../services/extractors/pdf.service.js';
import { extractWebsiteText } from '../services/extractors/website.service.js';
import { createChunks } from '../services/chunking.service.js';
import { Chunk } from '../models/chunks.models.js';
import { enqueueDocumentProcessing } from '../queues/queue.service.js';

export const createTextSource = async (req, res) => {
  try {
    const { knowledgeBaseId, content } = req.body;


    if (!knowledgeBaseId) {
      return res.status(400).json({
        success: false,
        message: 'Knowledge Base ID is required',
      });
    }

    if (!content?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Content is required',
      });
    }

    const knowledgeBase = await KnowledgeBase.findById(knowledgeBaseId);
    if (!knowledgeBase) {
      return res.status(404).json({
        success: false,
        message: 'Knowledge Base not found',
      });
    }

    const source = await Source.create({
      knowledgeBaseId,
      userId: req.user.id,
      sourceType: 'text',
      sourceName: req.body.title?.trim() || 'Text Source',
      extractedText: content.trim(),
      status: 'ready',
    });
    const chunks = await createChunks(content.trim());
    await Chunk.insertMany(
      chunks.map((chunk, index) => ({
        sourceId: source._id,
        knowledgeBaseId: knowledgeBaseId,
        userId: req.user.id,
        content: chunk,
        chunkIndex: index,
      }))
    );
    await enqueueDocumentProcessing(source._id);

    await KnowledgeBase.findByIdAndUpdate(knowledgeBaseId, {
      $inc: { totalSources: 1 },
    });

    return res.status(201).json({
      success: true,
      data: source,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create source',
    });
  }
};

export const createWebsiteSource = async (req, res) => {
  try {
    const { knowledgeBaseId, url } = req.body;

    if (!knowledgeBaseId) {
      return res.status(400).json({
        success: false,
        message: 'Knowledge Base ID is required',
      });
    }

    if (!url?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'URL is required',
      });
    }
    const extractionResult = await extractWebsiteText(url);
    if (!extractionResult.success) {
      return res.status(400).json({
        success: false,
        message: extractionResult.error,
      });
    }
    const source = await Source.create({
      knowledgeBaseId,
      userId: req.user.id,
      sourceType: 'website',
      sourceName: extractionResult.title,
      sourceUrl: url,
      status: 'ready', // Text is already extracted synchronously
      extractedText: extractionResult.text,
    });

    if (!extractionResult.success) {
      return res.status(400).json({
        success: false,
        message: extractionResult.error,
      });
    }
    const chunks = await createChunks(extractionResult.text);
    await Chunk.insertMany(
      chunks.map((chunk, index) => ({
        sourceId:source._id,
        knowledgeBaseId: knowledgeBaseId,
        userId: req.user.id,
        content: chunk,
        chunkIndex: index,
      }))
    );
    await enqueueDocumentProcessing(source._id);

    const knowledgeBase = await KnowledgeBase.findById(knowledgeBaseId);
    if (!knowledgeBase) {
      return res.status(404).json({
        success: false,
        message: 'Knowledge Base not found',
      });
    }
  
    await KnowledgeBase.findByIdAndUpdate(knowledgeBaseId, {
      $inc: { totalSources: 1 },
    });

    return res.status(201).json({
      success: true,
      data: source,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create website source',
    });
  }
};

export const uploadPdfSource = async (req, res) => {
  const file = req.file;
  try {
    const { knowledgeBaseId } = req.body;

    if (!knowledgeBaseId) {
      return res.status(400).json({
        success: false,
        message: 'Knowledge Base ID is required',
      });
    }

    if (!file) {
      return res.status(400).json({
        success: false,
        message: 'PDF file required',
      });
    }

    const result = await extractPdfText(file.path);
    const cleanedText = result.text.replace(/\s+/g, " ").trim();
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: `Failed to extract PDF text: ${result.error}`,
      });
    }

    const { text, pages, info } = result;

    const knowledgeBase = await KnowledgeBase.findOne({_id:knowledgeBaseId,userId:req.user.id});
    if (!knowledgeBase) {
      return res.status(404).json({
        success: false,
        message: 'Knowledge Base not found',
      });
    }
    const source = await Source.create({
      knowledgeBaseId,
      userId: req.user.id,
      sourceType: 'pdf',
      sourceName: file.originalname,
      status: 'ready', // Text is already extracted synchronously
      extractedText: cleanedText,
      pages: pages,
      info: info ? JSON.stringify(info) : undefined,
    });
    //chunking function
    const chunks = await createChunks(cleanedText);
    await Chunk.insertMany(
      chunks.map((chunk, index) => ({
        sourceId: source._id,
        knowledgeBaseId: knowledgeBaseId,
        userId: req.user.id,
        content: chunk,
        chunkIndex: index,
      }))
    );
    await enqueueDocumentProcessing(source._id);
   
    await KnowledgeBase.findByIdAndUpdate(knowledgeBaseId, {
      $inc: { totalSources: 1 },
    });

    return res.status(201).json({
      success: true,
      data: source,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: 'PDF upload failed',
    });
  } finally {
    // Delete the temporary file asynchronously to avoid blocking the event loop
    if (file?.path) {
      try {
        await fs.promises.unlink(file.path);
      } catch (err) {
        if (err.code !== 'ENOENT') {
          console.error('Failed to delete temporary upload file:', err);
        }
      }
    }
  }
};

export const getSourcesByKnowledgeBase = async (req, res) => {
  try {
    const { knowledgeBaseId } = req.params;

    // Exclude large raw extractedText payloads and skip Mongoose hydration for faster listing
    const sources = await Source.find({ knowledgeBaseId })
      .select('-extractedText')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: sources,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch sources',
    });
  }
};

export const deleteSource = async (req, res) => {
  try {
    const { sourceId } = req.params;

    const source = await Source.findById(sourceId);
    if (!source) {
      return res.status(404).json({
        success: false,
        message: 'Source not found',
      });
    }

    await Source.findByIdAndDelete(sourceId);
    await Chunk.deleteMany({ sourceId });

    await KnowledgeBase.findByIdAndUpdate(source.knowledgeBaseId, {
      $inc: { totalSources: -1 },
    });

    return res.status(200).json({
      success: true,
      message: 'Source deleted successfully',
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete source',
    });
  }
};
