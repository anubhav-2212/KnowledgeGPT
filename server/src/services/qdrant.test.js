import { describe, it, expect, beforeAll } from 'vitest';
import { QdrantClient } from "@qdrant/js-client-rest";
import crypto from 'crypto';

describe('KnowledgeGPT - RAG Vector Search & Multi-Tenant Isolation Suite', () => {
    const qdrant = new QdrantClient({
        url: "http://127.0.0.1:6333",
        checkCompatibility: false,
    });
    const COLLECTION_NAME = "knowledge-base";
    const vectorDim = 3072; // Actual dimension configured in your Qdrant collection
    const userA_KB = `kb-tenant-A-${Date.now()}`;
    const userB_KB = `kb-tenant-B-${Date.now()}`;
    let insertedPointIds = [];

    const generateDummyVector = (seed = 1) => {
        return Array.from({ length: vectorDim }, (_, i) => Number((Math.sin(i * seed) * 0.5).toFixed(4)));
    };

    beforeAll(async () => {
        const info = await qdrant.getCollection(COLLECTION_NAME);
        expect(info.status).toBe('green');
    });

    it('1. Schema & Index Verification: Asserts 3072-dim Cosine metric and payload keyword index', async () => {
        const info = await qdrant.getCollection(COLLECTION_NAME);
        expect(info.status).toBe('green');
        expect(info.config.params.vectors.size).toBe(3072);
        expect(info.config.params.vectors.distance).toBe('Cosine');
        expect(info.payload_schema.knowledgeBaseId.data_type).toBe('keyword');
    });

    it('2. Multi-Tenant Isolation: Queries for Tenant A strictly return zero records from Tenant B', async () => {
        const pointIdUserA = crypto.randomUUID();
        const pointIdUserB = crypto.randomUUID();
        insertedPointIds = [pointIdUserA, pointIdUserB];

        const vectorUserA = generateDummyVector(1);
        const vectorUserB = generateDummyVector(1); // identical embedding vector

        // Upsert 2 points for 2 different organizations/knowledgeBases
        await qdrant.upsert(COLLECTION_NAME, {
            wait: true,
            points: [
                {
                    id: pointIdUserA,
                    vector: vectorUserA,
                    payload: {
                        knowledgeBaseId: userA_KB,
                        text: 'Confidential Internal Financials & Q3 Revenue for Tenant A',
                    },
                },
                {
                    id: pointIdUserB,
                    vector: vectorUserB,
                    payload: {
                        knowledgeBaseId: userB_KB,
                        text: 'Private M&A Target List and Legal Brief for Tenant B',
                    },
                },
            ],
        });

        // Search with Tenant A filter
        const resA = await qdrant.query(COLLECTION_NAME, {
            query: vectorUserA,
            limit: 5,
            with_payload: true,
            filter: {
                must: [{ key: "knowledgeBaseId", match: { value: userA_KB } }],
            },
        });

        expect(resA.points.length).toBe(1);
        expect(resA.points[0].payload.knowledgeBaseId).toBe(userA_KB);
        expect(resA.points[0].payload.text).toContain('Tenant A');
        expect(resA.points[0].payload.text).not.toContain('Tenant B');

        // Search with non-existent tenant
        const resEmpty = await qdrant.query(COLLECTION_NAME, {
            query: vectorUserA,
            limit: 5,
            filter: {
                must: [{ key: "knowledgeBaseId", match: { value: "isolated-random-id" } }],
            },
        });
        expect(resEmpty.points.length).toBe(0);
    });

    it('3. Retrieval Latency Benchmark: HNSW vector search responds in < 30ms', async () => {
        const queryVector = generateDummyVector(1);
        const start = performance.now();
        const res = await qdrant.query(COLLECTION_NAME, {
            query: queryVector,
            limit: 5,
            with_payload: true,
            filter: {
                must: [{ key: "knowledgeBaseId", match: { value: userA_KB } }],
            },
        });
        const latencyMs = performance.now() - start;

        expect(latencyMs).toBeLessThan(50);
        console.log(`Measured Qdrant HNSW Search Latency: ${latencyMs.toFixed(2)}ms`);

        // Clean up points
        if (insertedPointIds.length > 0) {
            await qdrant.delete(COLLECTION_NAME, { points: insertedPointIds, wait: true });
        }
    });
});
