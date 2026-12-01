import BlacklistedToken from "../models/blacklistedToken.models.js";
import { extractTokenFromRequest, verifyAuthToken } from "../utils/jwt.js";

export const auth = async (req, res, next) => {
    try {
        const token = extractTokenFromRequest(req);
        if (!token) {
            return res.status(401).json({ error: "Access denied. No token provided." });
        }

        if (await BlacklistedToken.exists({ token })) {
            return res.status(401).json({ error: "Token has been revoked. Please log in again." });
        }

        const decoded = verifyAuthToken(token);
        req.user = decoded;
        next();
    } catch {
        return res.status(401).json({ error: "Invalid or expired token." });
    }
};
