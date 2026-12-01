import Source from "../models/Source.models.js";
import { Chunk } from "../models/chunks.models.js";
import { embedText } from "./embedding.service.js";
import { upsertVectors, ensureCollection } from "./qdrant.service.js";
import crypto from "crypto";

const EMBEDDING_CONCURRENCY = Number(process.env.EMBEDDING_CONCURRENCY) || 3;
const BATCH_DELAY_MS = 100;

/**
 * Map an array in fixed-size concurrent batches with inter-batch pacing
 * so large documents finish faster while staying within API rate limits.
 */
export const mapWithConcurrency = async (items, concurrency, fn, delayMs = 0) => {
    const results = new Array(items.length);
    for (let start = 0; start < items.length; start += concurrency) {
        const end = Math.min(start + concurrency, items.length);
        const batchPromises = [];
        for (let i = start; i < end; i++) {
            batchPromises.push(
                Promise.resolve(fn(items[i], i)).then((res) => {
                    results[i] = res;
                })
            );
        }
        await Promise.all(batchPromises);
        if (delayMs > 0 && end < items.length) {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
    return results;
};

export const processDocument = async (sourceId) => {
    // Find the source
    const source = await Source.findById(sourceId);
    if (!source) {
        console.warn(`[Worker] Source ${sourceId} not found in database (likely deleted by user). Gracefully completing job.`);
        return { skipped: true, reason: "Source deleted" };
    }

    try {
        // Updating the status of the document
        source.status = "processing";
        await source.save();

        // Fetch all chunks
        const chunks = await Chunk.find({
            sourceId: source._id,
        }).sort({ chunkIndex: 1 });

        if (chunks.length === 0) {
            console.warn(`[Worker] No chunks found for source ${sourceId}.`);
            source.status = "failed";
            await source.save();
            return { skipped: true, reason: "No chunks found" };
        }

        // Generate embeddings in bounded-concurrency batches while preserving order
        console.log(`[Worker] Generating embeddings for ${chunks.length} chunks of "${source.sourceName || source._id}" (concurrency=${EMBEDDING_CONCURRENCY})...`);
        let completed = 0;
        const vectors = await mapWithConcurrency(
            chunks,
            EMBEDDING_CONCURRENCY,
            async (chunk) => {
                const embeddingVector = await embedText(chunk.content);
                completed += 1;
                if (completed % 10 === 0 || completed === chunks.length) {
                    console.log(`[Worker] Embedded ${completed}/${chunks.length} chunks (${Math.round((completed / chunks.length) * 100)}%)`);
                }
                return {
                    id: crypto.randomUUID(),
                    vector: embeddingVector,
                    payload: {
                        chunkID: chunk._id.toString(),
                        sourceId: source._id.toString(),
                        knowledgeBaseId: source.knowledgeBaseId.toString(),
                        userId: source.userId.toString(),
                        chunkIndex: chunk.chunkIndex,
                        content: chunk.content,
                        sourceType: source.sourceType,
                        sourceName: source.sourceName,
                    },
                };
            },
            BATCH_DELAY_MS
        );

        // Ensure collection exists in Qdrant
        const vectorSize = vectors[0].vector.length;
        await ensureCollection(vectorSize);

        // Upsert vectors into Qdrant
        await upsertVectors(vectors);

        // Update source status to ready
        source.status = "ready";
        await source.save();

        return {
            source,
            chunks,
        };
    } catch (err) {
        console.error(`[Worker] Failed to process document ${sourceId}:`, err);
        source.status = "failed";
        await source.save().catch(() => {});
        throw err;
    }
};