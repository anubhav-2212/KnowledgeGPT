import bcryptjs from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { User } from "../models/User.models.js";
import BlacklistedToken from "../models/blacklistedToken.models.js";
import {
    signAuthToken,
    getAuthCookieOptions,
    extractTokenFromRequest,
} from "../utils/jwt.js";

const getGoogleClient = () => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
        return null;
    }
    return { client: new OAuth2Client(clientId), clientId };
};

/** Issue both an HttpOnly session cookie and a Bearer token in the JSON payload. */
const sendAuthSuccess = (res, statusCode, message, user) => {
    const token = signAuthToken(user._id);
    res.cookie("token", token, getAuthCookieOptions());

    return res.status(statusCode).json({
        message,
        token,
        data: {
            id: user._id,
            name: user.name,
            email: user.email,
            avatar: user.avatar || null,
        },
    });
};

export const registerUser = async (req, res) => {
    try {
        const name = req.body?.name?.trim();
        const email = req.body?.email?.trim().toLowerCase();
        const password = req.body?.password;

        if (!name || !email || !password) {
            return res.status(400).json({ error: "Please provide name, email, and password." });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ error: "User already exists with this email." });
        }

        const hashedPassword = await bcryptjs.hash(password, 10);
        const savedUser = await User.create({
            name,
            email,
            password: hashedPassword,
        });

        return sendAuthSuccess(res, 201, "User registered successfully", savedUser);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

export const loginUser = async (req, res) => {
    try {
        const email = req.body?.email?.trim().toLowerCase();
        const password = req.body?.password;

        if (!email || !password) {
            return res.status(400).json({ error: "Please provide email and password." });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ error: "Invalid email or password." });
        }

        // Google-only accounts have password=null; fail cleanly instead of crashing bcryptjs.compare
        if (!user.password) {
            return res.status(400).json({
                error: "This account uses Google Sign-In. Please continue with Google.",
            });
        }

        const isMatch = await bcryptjs.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ error: "Invalid email or password." });
        }

        return sendAuthSuccess(res, 200, "Login successful", user);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

export const logoutUser = async (req, res) => {
    try {
        const token = extractTokenFromRequest(req);
        if (token) {
            await BlacklistedToken.create({ token }).catch(() => {});
        }

        const { maxAge: _maxAge, ...clearOptions } = getAuthCookieOptions();
        res.clearCookie("token", clearOptions);

        return res.status(200).json({ message: "Logout successful" });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

export const getMe = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select("-password");
        if (!user) {
            return res.status(401).json({ error: "User account no longer exists." });
        }
        return res.status(200).json({ data: user });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
};

export const getProfile = getMe;

export const googleAuth = async (req, res) => {
    try {
        console.log("[Auth][Google] Received /auth/google request", {
            origin: req.headers?.origin,
            hasCredential: Boolean(req.body?.credential),
            hasGoogleClientId: Boolean(process.env.GOOGLE_CLIENT_ID),
        });

        const { credential } = req.body || {};
        if (!credential) {
            return res.status(400).json({ error: "Google credential token is required." });
        }

        const googleConfig = getGoogleClient();
        if (!googleConfig) {
            console.error("[Auth][Google] Missing GOOGLE_CLIENT_ID env var on server.");
            return res.status(500).json({ error: "Google OAuth is not configured on the server." });
        }

        let payload;
        try {
            const ticket = await googleConfig.client.verifyIdToken({
                idToken: credential,
                audience: googleConfig.clientId,
            });
            payload = ticket.getPayload();
        } catch (verifyErr) {
            console.error("[Auth][Google] verifyIdToken failed:", verifyErr.message);
            return res.status(401).json({
                error: `Invalid or expired Google credential: ${verifyErr.message}`,
            });
        }

        if (!payload?.email) {
            console.error("[Auth][Google] Missing email in verified payload");
            return res.status(400).json({ error: "Invalid Google token payload." });
        }

        const { sub: googleId, email, name, picture } = payload;
        const normalizedEmail = email.trim().toLowerCase();

        let user = await User.findOne({
            $or: [{ googleId }, { email: normalizedEmail }],
        });

        if (user) {
            if (!user.googleId) user.googleId = googleId;
            if (!user.avatar && picture) user.avatar = picture;
            await user.save();
        } else {
            user = await User.create({
                name: name || normalizedEmail.split("@")[0],
                email: normalizedEmail,
                googleId,
                avatar: picture || null,
                authProvider: "google",
            });
        }

        console.log("[Auth][Google] Authenticated user:", user._id.toString());
        return sendAuthSuccess(res, 200, "Google login successful", user);
    } catch (error) {
        console.error("[Auth][Google] Unexpected error:", error);
        return res.status(500).json({ error: error.message || "Failed to authenticate with Google." });
    }
};
