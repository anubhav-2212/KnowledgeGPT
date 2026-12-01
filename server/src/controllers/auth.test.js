import { describe, it, expect, vi, beforeEach } from "vitest";
import bcryptjs from "bcryptjs";

const { mockUserModel, mockBlacklistModel, mockVerifyIdToken } = vi.hoisted(() => ({
    mockUserModel: {
        findOne: vi.fn(),
        create: vi.fn(),
        findById: vi.fn(),
    },
    mockBlacklistModel: {
        exists: vi.fn(),
        create: vi.fn(),
    },
    mockVerifyIdToken: vi.fn(),
}));

vi.mock("../models/User.models.js", () => ({ User: mockUserModel }));
vi.mock("../models/blacklistedToken.models.js", () => ({ default: mockBlacklistModel }));
vi.mock("google-auth-library", () => ({
    OAuth2Client: class {
        verifyIdToken(opts) {
            return mockVerifyIdToken(opts);
        }
    },
}));

import {
    registerUser,
    loginUser,
    logoutUser,
    getMe,
    googleAuth,
} from "./auth.controller.js";
import { auth } from "../middleware/auth.middleware.js";
import { getAuthCookieOptions, signAuthToken } from "../utils/jwt.js";

const createMockRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        cookies: {},
        clearedCookies: {},
    };
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (payload) => {
        res.body = payload;
        return res;
    };
    res.cookie = (name, val, opts) => {
        res.cookies[name] = { val, opts };
        return res;
    };
    res.clearCookie = (name, opts) => {
        res.clearedCookies[name] = opts;
        return res;
    };
    return res;
};

describe("KnowledgeGPT - Auth Security & Dual-Token Regression Suite", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.JWT_SECRET = "test_jwt_secret_key";
        process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
        delete process.env.NODE_ENV;
        delete process.env.RENDER;
    });

    it("1. registerUser rejects missing name with 400 instead of crashing on .trim()", async () => {
        const res = createMockRes();
        await registerUser({ body: { email: "test@example.com", password: "password123" } }, res);

        expect(res.statusCode).toBe(400);
        expect(res.body.error).toContain("name");
    });

    it("2. registerUser normalizes email, sets HttpOnly cookie, and returns Bearer token", async () => {
        mockUserModel.findOne.mockResolvedValue(null);
        mockUserModel.create.mockResolvedValue({
            _id: "user-1",
            name: "Anubhav",
            email: "user@example.com",
            avatar: null,
        });

        const res = createMockRes();
        await registerUser(
            { body: { name: " Anubhav ", email: "  USER@Example.COM ", password: "password123" } },
            res
        );

        expect(mockUserModel.findOne).toHaveBeenCalledWith({ email: "user@example.com" });
        expect(res.statusCode).toBe(201);
        expect(res.body.token).toBeTruthy();
        expect(res.cookies.token.val).toBe(res.body.token);
        expect(res.cookies.token.opts.httpOnly).toBe(true);
    });

    it("3. loginUser returns clean 400 when a Google-only user (password=null) submits password login", async () => {
        mockUserModel.findOne.mockResolvedValue({
            _id: "google-user-1",
            email: "google@example.com",
            password: null,
        });

        const res = createMockRes();
        await loginUser({ body: { email: "GOOGLE@example.com", password: "password123" } }, res);

        expect(mockUserModel.findOne).toHaveBeenCalledWith({ email: "google@example.com" });
        expect(res.statusCode).toBe(400);
        expect(res.body.error).toContain("Google Sign-In");
    });

    it("4. loginUser succeeds with valid password and issues dual cookie + token", async () => {
        const passwordHash = await bcryptjs.hash("Secret123!", 4);
        mockUserModel.findOne.mockResolvedValue({
            _id: "user-2",
            name: "Demo",
            email: "demo@example.com",
            password: passwordHash,
        });

        const res = createMockRes();
        await loginUser({ body: { email: "demo@example.com", password: "Secret123!" } }, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.token).toBeTruthy();
        expect(res.cookies.token.val).toBe(res.body.token);
    });

    it("5. auth middleware accepts Authorization: Bearer token when cookies are blocked, and rejects blacklisted tokens", async () => {
        const token = signAuthToken("user-bearer-1");
        mockBlacklistModel.exists.mockResolvedValue(null);

        const req = { cookies: {}, headers: { authorization: `Bearer ${token}` } };
        const res = createMockRes();
        const next = vi.fn();

        await auth(req, res, next);
        expect(next).toHaveBeenCalledOnce();
        expect(req.user.id).toBe("user-bearer-1");

        // Now simulate revoked/blacklisted token after logout
        mockBlacklistModel.exists.mockResolvedValue({ _id: "bl-1" });
        const nextBlocked = vi.fn();
        const resBlocked = createMockRes();
        await auth(req, resBlocked, nextBlocked);

        expect(nextBlocked).not.toHaveBeenCalled();
        expect(resBlocked.statusCode).toBe(401);
    });

    it("6. logoutUser blacklists Bearer token and clears cookie", async () => {
        mockBlacklistModel.create.mockResolvedValue({});
        const res = createMockRes();
        await logoutUser({ cookies: {}, headers: { authorization: "Bearer tok-123" } }, res);

        expect(mockBlacklistModel.create).toHaveBeenCalledWith({ token: "tok-123" });
        expect(res.statusCode).toBe(200);
        expect(res.clearedCookies.token.httpOnly).toBe(true);
    });

    it("7. getMe returns 401 when user record no longer exists instead of 200 { data: null }", async () => {
        mockUserModel.findById.mockReturnValue({
            select: vi.fn().mockResolvedValue(null),
        });

        const res = createMockRes();
        await getMe({ user: { id: "deleted-user" } }, res);

        expect(res.statusCode).toBe(401);
    });

    it("8. googleAuth returns 401 on invalid Google credential and getAuthCookieOptions enables cross-site cookies on Render", async () => {
        mockVerifyIdToken.mockRejectedValue(new Error("Invalid token signature"));

        const res = createMockRes();
        await googleAuth({ body: { credential: "bad-token" } }, res);
        expect(res.statusCode).toBe(401);

        process.env.RENDER = "true";
        const opts = getAuthCookieOptions();
        expect(opts.sameSite).toBe("none");
        expect(opts.secure).toBe(true);
    });
});
