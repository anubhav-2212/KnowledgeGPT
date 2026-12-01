import { createAsyncThunk } from "@reduxjs/toolkit";

import {
    loginUser,
    registerUser,
    googleLoginApi,
    getCurrentUser,
    getUserProfile,
    logoutUser,
} from "../../api/auth.api";
import { clearAuthToken, getAuthToken, setAuthToken } from "../../utils/authStorage";

const formatAuthError = (error, fallbackMessage) => {
    if (error.response?.data?.error) {
        return error.response.data.error;
    }
    if (error.code === "ECONNABORTED") {
        return "Backend server is waking up (timeout). Please retry in a few seconds.";
    }
    if (!error.response) {
        const apiUrl = import.meta.env.VITE_API_URL || "(VITE_API_URL not set)";
        return `Cannot reach backend (${apiUrl}). Check CORS, Render status, or network connection.`;
    }
    return fallbackMessage;
};

// Google Login
export const googleLogin = createAsyncThunk(
    "auth/googleLogin",
    async (credential, { rejectWithValue }) => {
        try {
            console.log("[Auth] Calling POST /auth/google", {
                apiUrl: import.meta.env.VITE_API_URL,
                credentialLength: credential?.length || 0,
            });
            const response = await googleLoginApi(credential);

            if (!response.data?.data) {
                console.error("[Auth] Unexpected /auth/google response shape:", response.data);
                return rejectWithValue(
                    "Unexpected server response from /auth/google. Verify VITE_API_URL points to your backend /api/v1."
                );
            }

            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            console.log("[Auth] Google login succeeded for:", response.data.data.email);
            return response.data.data;
        } catch (error) {
            console.error("[Auth] googleLogin failed:", {
                status: error.response?.status,
                data: error.response?.data,
                code: error.code,
                message: error.message,
            });
            return rejectWithValue(
                formatAuthError(error, "Google authentication failed. Please try again.")
            );
        }
    }
);

// Login
export const login = createAsyncThunk(
    "auth/login",
    async (credentials, { rejectWithValue }) => {
        try {
            const response = await loginUser(credentials);
            if (!response.data?.data) {
                return rejectWithValue(
                    "Unexpected server response. Verify VITE_API_URL points to your backend /api/v1."
                );
            }
            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                formatAuthError(error, "Login failed. Please try again.")
            );
        }
    }
);

// Register
export const register = createAsyncThunk(
    "auth/register",
    async (userData, { rejectWithValue }) => {
        try {
            const response = await registerUser(userData);
            if (!response.data?.data) {
                return rejectWithValue(
                    "Unexpected server response. Verify VITE_API_URL points to your backend /api/v1."
                );
            }
            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                formatAuthError(error, "Registration failed. Please try again.")
            );
        }
    }
);

// Get current user
export const fetchCurrentUser = createAsyncThunk(
    "auth/fetchCurrentUser",
    async (_, { rejectWithValue }) => {
        try {
            // If no local Bearer token exists, fail fast (5s) so unauthenticated visitors reach /auth quickly even during Render cold starts
            const hasLocalToken = Boolean(getAuthToken());
            const response = hasLocalToken
                ? await getCurrentUser()
                : await Promise.race([
                      getCurrentUser(),
                      new Promise((_, reject) =>
                          setTimeout(() => reject(new Error("No local token and cold-start check timed out")), 5000)
                      ),
                  ]);

            if (!response.data?.data) {
                clearAuthToken();
                return rejectWithValue(null);
            }
            return response.data.data;
        } catch (error) {
            if (error.response?.status === 401) {
                clearAuthToken();
            }
            return rejectWithValue(null);
        }
    }
);

// Get profile
export const getProfile = createAsyncThunk(
    "auth/getProfile",
    async (_, { rejectWithValue }) => {
        try {
            const response = await getUserProfile();
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                formatAuthError(error, "Failed to fetch profile.")
            );
        }
    }
);

// Logout
export const logout = createAsyncThunk(
    "auth/logout",
    async () => {
        try {
            await logoutUser();
        } catch {
            // Always clear local session token even if backend cookie is expired/unreachable
        } finally {
            clearAuthToken();
        }
        return true;
    }
);
