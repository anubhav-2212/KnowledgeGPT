import axios from "axios";
import { clearAuthToken, getAuthToken } from "../utils/authStorage";

let unauthorizedHandler = null;

/** Register a Redux callback invoked whenever an authenticated request receives 401. */
export const setUnauthorizedHandler = (handler) => {
    unauthorizedHandler = handler;
};

export const notifyUnauthorized = () => {
    clearAuthToken();
    if (typeof unauthorizedHandler === "function") {
        unauthorizedHandler();
    }
};

const rawApiUrl = import.meta.env.VITE_API_URL;
const normalizedBaseUrl = rawApiUrl ? rawApiUrl.replace(/\/+$/, "") : "";

if (!normalizedBaseUrl) {
    console.error(
        "[Axios] VITE_API_URL is missing! API calls will hit the Vercel origin instead of your Render backend."
    );
}

const Api = axios.create({
    baseURL: normalizedBaseUrl,
    headers: {
        "Content-Type": "application/json",
    },
    withCredentials: true,
    timeout: 60000, // Allow up to 60s for Render free-tier cold starts
});

// Attach Bearer token alongside HttpOnly cookies so auth works even when third-party cookies are blocked
Api.interceptors.request.use((config) => {
    const token = getAuthToken();
    if (token) {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

// Automatically clear expired sessions via Redux and log diagnostic error details
Api.interceptors.response.use(
    (response) => response,
    (error) => {
        const status = error.response?.status;
        const url = error.config?.url || "";

        if (status !== 401 || !url.includes("/auth/me")) {
            console.error("[API Error]", {
                url: `${error.config?.baseURL || ""}${url}`,
                status: status || "NETWORK_OR_CORS_ERROR",
                code: error.code,
                message: error.response?.data?.error || error.message,
            });
        }

        if (status === 401) {
            const isPublicAuthAttempt =
                url.includes("/auth/login") ||
                url.includes("/auth/register") ||
                url.includes("/auth/google") ||
                url.includes("/auth/logout");

            if (!isPublicAuthAttempt) {
                notifyUnauthorized();
            }
        }
        return Promise.reject(error);
    }
);

export default Api;
