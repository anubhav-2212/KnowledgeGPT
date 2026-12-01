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

const Api = axios.create({
    baseURL: import.meta.env.VITE_API_URL,
    headers: {
        "Content-Type": "application/json",
    },
    withCredentials: true,
    timeout: 20000,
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

// Automatically clear expired sessions via Redux instead of forcing a full-page reload loop
Api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            const url = error.config?.url || "";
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
