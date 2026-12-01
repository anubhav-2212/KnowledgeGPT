import jwt from "jsonwebtoken";

const DEV_FALLBACK_SECRET = "default_jwt_secret_dev";

/**
 * Resolve the JWT signing/verification secret consistently across controllers and middleware.
 */
export const getJwtSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (secret) return secret;
    if (process.env.NODE_ENV === "production" || process.env.RENDER) {
        throw new Error("JWT_SECRET environment variable is required in production.");
    }
    return DEV_FALLBACK_SECRET;
};

/** Sign a 24h JWT for an authenticated user ID. */
export const signAuthToken = (userId) => {
    return jwt.sign({ id: userId }, getJwtSecret(), { expiresIn: "24h" });
};

/** Verify and decode a JWT using the shared secret. */
export const verifyAuthToken = (token) => {
    return jwt.verify(token, getJwtSecret());
};

/**
 * Determine whether cookies require cross-site Secure + SameSite=None attributes.
 * Render automatically sets RENDER=true even if NODE_ENV was omitted.
 */
export const getAuthCookieOptions = () => {
    const isProduction = process.env.NODE_ENV === "production" || Boolean(process.env.RENDER);
    return {
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: isProduction ? "none" : "lax",
        secure: isProduction,
    };
};

/** Extract JWT from either HttpOnly cookie or Authorization: Bearer header. */
export const extractTokenFromRequest = (req) => {
    if (req.cookies?.token) {
        return req.cookies.token;
    }
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        const bearerToken = authHeader.slice(7).trim();
        return bearerToken || null;
    }
    return null;
};
