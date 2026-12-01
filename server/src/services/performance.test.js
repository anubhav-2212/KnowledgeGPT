import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import jwt from "jsonwebtoken";
import bcryptjs from "bcryptjs";
import { performance } from "node:perf_hooks";
import { createChunks } from "./chunking.service.js";
import { extractWebsiteText } from "./extractors/website.service.js";
import { mapWithConcurrency } from "./document-processing.service.js";

/** Compute a percentile (0-100) from an unsorted numeric array. */
const percentile = (values, p) => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return sorted[idx];
};

describe("KnowledgeGPT - Extended Performance Metrics Suite", () => {
    let mockOriginServer;
    let mockOriginUrl;
    let expressServer;
    let expressUrl;

    beforeAll(async () => {
        // Local HTML origin server to benchmark extractWebsiteText() end-to-end (axios + cheerio)
        const heavyParagraphs = Array.from(
            { length: 400 },
            (_, i) =>
                `<p>Section ${i}: KnowledgeGPT processes enterprise PDFs, websites, and notes into semantic embeddings stored in Qdrant for fast retrieval.</p>`
        ).join("\n");

        const heavyHtml = `
            <!DOCTYPE html>
            <html>
                <head>
                    <title>KnowledgeGPT Performance Benchmark Page</title>
                    <style>body { font-family: sans-serif; } .hidden { display: none; }</style>
                    <script>console.log("analytics stub ".repeat(500));</script>
                </head>
                <body>
                    <nav><a href="/">Home</a><a href="/docs">Docs</a></nav>
                    <main>${heavyParagraphs}</main>
                    <noscript>Enable JavaScript</noscript>
                    <iframe src="https://example.com/embed"></iframe>
                    <footer>Copyright 2026 KnowledgeGPT</footer>
                </body>
            </html>
        `;

        mockOriginServer = http.createServer((req, res) => {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(heavyHtml);
        });

        await new Promise((resolve) => mockOriginServer.listen(0, "127.0.0.1", resolve));
        const originAddr = mockOriginServer.address();
        mockOriginUrl = `http://127.0.0.1:${originAddr.port}`;

        // Local Express server mirroring server.js middleware + SSE streaming path
        const app = express();
        app.use(cors({ origin: true, credentials: true }));
        app.use(cookieParser());
        app.use(express.json());

        app.get("/api/hello", (req, res) => {
            res.json({ success: true, message: "Hello from the Express backend!" });
        });

        app.post("/api/v1/chat/stream-bench", (req, res) => {
            res.setHeader("Content-Type", "text/event-stream");
            res.setHeader("Cache-Control", "no-cache, no-transform");
            res.setHeader("Connection", "keep-alive");
            res.flushHeaders?.();

            const citations = Array.from({ length: 5 }, (_, idx) => ({
                id: `chunk-${idx}`,
                score: 0.92 - idx * 0.03,
                content: "Retrieved knowledge chunk context.",
                sourceName: "benchmark.pdf",
                sourceType: "pdf",
                chunkIndex: idx,
            }));

            res.write(`data: ${JSON.stringify({ type: "citations", citations })}\n\n`);
            for (let i = 0; i < 100; i++) {
                res.write(`data: ${JSON.stringify({ type: "chunk", text: `token-${i} ` })}\n\n`);
            }
            res.write(`data: ${JSON.stringify({ type: "done", answer: "complete" })}\n\n`);
            res.end();
        });

        expressServer = http.createServer(app);
        await new Promise((resolve) => expressServer.listen(0, "127.0.0.1", resolve));
        const appAddr = expressServer.address();
        expressUrl = `http://127.0.0.1:${appAddr.port}`;
    });

    afterAll(async () => {
        await Promise.all([
            mockOriginServer ? new Promise((r) => mockOriginServer.close(r)) : Promise.resolve(),
            expressServer ? new Promise((r) => expressServer.close(r)) : Promise.resolve(),
        ]);
    });

    it("KG-PERF-01: Chunking throughput across 5KB, 50KB, and 250KB documents", async () => {
        const baseParagraph =
            "Retrieval-Augmented Generation grounds LLM answers in verified workspace documents with vector citations. ";
        const sizes = [
            { label: "5KB", targetChars: 5_000 },
            { label: "50KB", targetChars: 50_000 },
            { label: "250KB", targetChars: 250_000 },
        ];

        const results = [];
        for (const { label, targetChars } of sizes) {
            const text = baseParagraph.repeat(Math.ceil(targetChars / baseParagraph.length)).slice(0, targetChars);
            const start = performance.now();
            const chunks = await createChunks(text);
            const durationMs = performance.now() - start;

            results.push({
                label,
                chars: text.length,
                chunks: chunks.length,
                durationMs: Number(durationMs.toFixed(2)),
                charsPerMs: Math.round(text.length / Math.max(durationMs, 0.01)),
            });

            expect(chunks.length).toBeGreaterThan(0);
            expect(durationMs).toBeLessThan(500);
        }

        console.log("[KG-PERF-01] Chunking Scaling:", JSON.stringify(results));
    });

    it("KG-PERF-02: Website HTML fetch, Cheerio DOM stripping, and sanitization latency", async () => {
        const latencies = [];
        let lastCleanLength = 0;

        for (let i = 0; i < 5; i++) {
            const start = performance.now();
            const res = await extractWebsiteText(mockOriginUrl);
            const durationMs = performance.now() - start;

            expect(res.success).toBe(true);
            expect(res.title).toBe("KnowledgeGPT Performance Benchmark Page");
            expect(res.text).not.toContain("analytics stub");
            expect(res.text).not.toContain("Copyright 2026");

            latencies.push(durationMs);
            lastCleanLength = res.text.length;
        }

        const avgMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;
        const p95Ms = percentile(latencies, 95);

        console.log(
            `[KG-PERF-02] Website Extractor (5 runs): avg=${avgMs.toFixed(2)}ms, p95=${p95Ms.toFixed(2)}ms, cleanChars=${lastCleanLength}`
        );
        expect(p95Ms).toBeLessThan(200);
    });

    it("KG-PERF-03: JWT sign/verify throughput & bcryptjs cost-10 hashing latency", async () => {
        const secret = "benchmark_jwt_secret";
        const signVerifyLatencies = [];

        const jwtStart = performance.now();
        for (let i = 0; i < 1000; i++) {
            const t0 = performance.now();
            const token = jwt.sign({ id: `user-${i}` }, secret, { expiresIn: "24h" });
            const decoded = jwt.verify(token, secret);
            signVerifyLatencies.push(performance.now() - t0);
            expect(decoded.id).toBe(`user-${i}`);
        }
        const jwtTotalMs = performance.now() - jwtStart;
        const jwtOpsPerSec = Math.round(1000 / (jwtTotalMs / 1000));
        const jwtP95Ms = percentile(signVerifyLatencies, 95);

        const bcryptLatencies = [];
        for (let i = 0; i < 5; i++) {
            const t0 = performance.now();
            const hash = await bcryptjs.hash("BenchmarkPassword123!", 10);
            const ok = await bcryptjs.compare("BenchmarkPassword123!", hash);
            bcryptLatencies.push(performance.now() - t0);
            expect(ok).toBe(true);
        }
        const bcryptAvgMs = bcryptLatencies.reduce((a, b) => a + b, 0) / bcryptLatencies.length;

        console.log(
            `[KG-PERF-03] Auth Crypto: JWT=${jwtOpsPerSec} sign+verify/sec (p95=${jwtP95Ms.toFixed(3)}ms), bcrypt(10) hash+compare avg=${bcryptAvgMs.toFixed(2)}ms`
        );
        expect(jwtP95Ms).toBeLessThan(5);
        expect(bcryptAvgMs).toBeLessThan(1000);
    });

    it("KG-PERF-04: Express HTTP concurrency (50 parallel requests) & SSE 100-token stream latency", async () => {
        const reqLatencies = [];
        const batchStart = performance.now();

        await Promise.all(
            Array.from({ length: 50 }, async () => {
                const t0 = performance.now();
                const res = await fetch(`${expressUrl}/api/hello`);
                const data = await res.json();
                reqLatencies.push(performance.now() - t0);
                expect(data.success).toBe(true);
            })
        );

        const batchTotalMs = performance.now() - batchStart;
        const p50 = percentile(reqLatencies, 50);
        const p95 = percentile(reqLatencies, 95);
        const rps = Math.round(50 / (batchTotalMs / 1000));

        // SSE 100-token stream test
        const sseStart = performance.now();
        const sseRes = await fetch(`${expressUrl}/api/v1/chat/stream-bench`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ knowledgeBaseId: "kb-1", question: "test" }),
        });
        const ttfbMs = performance.now() - sseStart;
        const bodyText = await sseRes.text();
        const sseTotalMs = performance.now() - sseStart;

        const eventsCount = bodyText.trim().split("\n\n").length;
        expect(eventsCount).toBe(102); // 1 citations + 100 chunks + 1 done

        console.log(
            `[KG-PERF-04] Express HTTP (50 concurrent): total=${batchTotalMs.toFixed(2)}ms, rps=${rps}, p50=${p50.toFixed(2)}ms, p95=${p95.toFixed(2)}ms`
        );
        console.log(
            `[KG-PERF-04] SSE Stream (102 events): TTFB=${ttfbMs.toFixed(2)}ms, total=${sseTotalMs.toFixed(2)}ms`
        );
        expect(p95).toBeLessThan(200);
        expect(sseTotalMs).toBeLessThan(200);
    });

    it("KG-PERF-05: RAG vector payload shaping (300x768-dim) & context/citation assembly", () => {
        const vectorDim = 768;
        const unitVector = Array.from({ length: vectorDim }, (_, i) => Number((Math.sin(i) * 0.1).toFixed(4)));
        const chunkCount = 300;
        const sampleContent = "KnowledgeGPT semantic chunk content for Qdrant indexing. ".repeat(18);

        const memBefore = process.memoryUsage().heapUsed;
        const shapeStart = performance.now();
        const points = Array.from({ length: chunkCount }, (_, i) => ({
            id: crypto.randomUUID(),
            vector: unitVector,
            payload: {
                chunkID: `chunk-${i}`,
                sourceId: "source-bench-1",
                knowledgeBaseId: "kb-bench-1",
                userId: "user-bench-1",
                chunkIndex: i,
                content: sampleContent,
                sourceType: "pdf",
                sourceName: "enterprise-manual.pdf",
            },
        }));
        const shapeMs = performance.now() - shapeStart;
        const payloadBytes = Buffer.byteLength(JSON.stringify(points), "utf8");
        const memDeltaKB = Math.round((process.memoryUsage().heapUsed - memBefore) / 1024);

        const ctxStart = performance.now();
        const context = points
            .slice(0, 25)
            .map((r) => r.payload?.content)
            .filter(Boolean)
            .join("\n\n---\n\n");
        const citations = points.slice(0, 25).map((item, idx) => ({
            id: item.id,
            score: 0.95 - idx * 0.01,
            content: item.payload.content,
            sourceName: item.payload.sourceName,
            sourceType: item.payload.sourceType,
            sourceId: item.payload.sourceId,
            chunkIndex: item.payload.chunkIndex,
        }));
        const ctxMs = performance.now() - ctxStart;

        console.log(
            `[KG-PERF-05] Vector Payload (300x768-dim): shape=${shapeMs.toFixed(2)}ms, jsonSize=${(payloadBytes / (1024 * 1024)).toFixed(2)}MB, heapDelta=${memDeltaKB}KB, context+citations(k=25)=${ctxMs.toFixed(3)}ms`
        );
        expect(points.length).toBe(chunkCount);
        expect(citations.length).toBe(25);
        expect(context.length).toBeGreaterThan(0);
        expect(shapeMs).toBeLessThan(100);
    });

    it("KG-PERF-06: Client ReadableStream SSE decoder throughput (1,000 chunk frames)", async () => {
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        const totalFrames = 1000;

        const stream = new ReadableStream({
            start(controller) {
                for (let i = 0; i < totalFrames; i++) {
                    controller.enqueue(
                        encoder.encode(`data: ${JSON.stringify({ type: "chunk", text: `word-${i} ` })}\n\n`)
                    );
                }
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done", answer: "ok" })}\n\n`));
                controller.close();
            },
        });

        const start = performance.now();
        const reader = stream.getReader();
        let buffer = "";
        let parsedChunks = 0;
        let doneEvents = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed.startsWith("data: ")) {
                    const event = JSON.parse(trimmed.slice(6));
                    if (event.type === "chunk") parsedChunks++;
                    else if (event.type === "done") doneEvents++;
                }
            }
        }
        const durationMs = performance.now() - start;

        console.log(
            `[KG-PERF-06] SSE Client Decoder (${totalFrames} frames): duration=${durationMs.toFixed(2)}ms, frames/ms=${Math.round(totalFrames / Math.max(durationMs, 0.01))}`
        );
        expect(parsedChunks).toBe(totalFrames);
        expect(doneEvents).toBe(1);
        expect(durationMs).toBeLessThan(100);
    });

    it("KG-PERF-07: Bounded-concurrency batching speedup & order preservation (concurrency=3)", async () => {
        const items = Array.from({ length: 12 }, (_, i) => i);
        const simulatedWork = async (val) => {
            await new Promise((r) => setTimeout(r, 15));
            return val * 2;
        };

        const seqStart = performance.now();
        const seqOut = [];
        for (const item of items) {
            seqOut.push(await simulatedWork(item));
        }
        const seqMs = performance.now() - seqStart;

        const batchStart = performance.now();
        const batchOut = await mapWithConcurrency(items, 3, simulatedWork, 0);
        const batchMs = performance.now() - batchStart;

        const speedup = seqMs / Math.max(batchMs, 0.01);
        console.log(
            `[KG-PERF-07] Batch Concurrency (12 items, 15ms I/O): sequential=${seqMs.toFixed(2)}ms, concurrency(3)=${batchMs.toFixed(2)}ms, speedup=${speedup.toFixed(2)}x`
        );

        expect(batchOut).toEqual(seqOut);
        expect(speedup).toBeGreaterThan(2.0);
    });
});
