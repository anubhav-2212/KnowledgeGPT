const AUTH_TOKEN_KEY = "kgpt_auth_token";

export const getAuthToken = () => {
    try {
        return localStorage.getItem(AUTH_TOKEN_KEY);
    } catch {
        return null;
    }
};

export const setAuthToken = (token) => {
    if (!token) return;
    try {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
    } catch {
        // Ignore storage errors in restricted browsing contexts
    }
};

export const clearAuthToken = () => {
    try {
        localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
        // Ignore storage errors
    }
};
