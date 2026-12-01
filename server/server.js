import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";

import connectDB from "./src/utils/mongoDb.js";

import authRoutes from "./src/routes/auth.routes.js";
import kbRoutes from "./src/routes/knowledgebase.routes.js";
import sourceRoutes from "./src/routes/source.routes.js";
import chatRoutes from "./src/routes/chat.routes.js";

const app = express();

// Trust Render / reverse proxy headers so secure cookies and protocol detection work reliably
app.set("trust proxy", 1);

const PORT = process.env.PORT || 5000;

// Middleware
const allowedOrigins = [
    "http://localhost:5173",
    process.env.CLIENT_URL?.replace(/\/+$/, ""),
].filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            const normalizedOrigin = origin?.replace(/\/+$/, "");
            if (!origin || allowedOrigins.includes(normalizedOrigin)) {
                return callback(null, true);
            }
            return callback(new Error(`Origin ${origin} not allowed by CORS`));
        },
        credentials: true,
    })
);


app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API Routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/knowledge-base", kbRoutes);
app.use("/api/v1/sources", sourceRoutes);
app.use("/api/v1/chat", chatRoutes);

// Health Check
app.get("/api/hello", (req, res) => {
    res.json({
        success: true,
        message: "Hello from the Express backend!",
    });
});

// Database
connectDB();

// Start Server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});