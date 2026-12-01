import { createAsyncThunk } from "@reduxjs/toolkit";

import {
    loginUser,
    registerUser,
    googleLoginApi,
    getCurrentUser,
    getUserProfile,
    logoutUser,
} from "../../api/auth.api";
import { clearAuthToken, setAuthToken } from "../../utils/authStorage";

// Google Login
export const googleLogin = createAsyncThunk(
    "auth/googleLogin",
    async (credential, { rejectWithValue }) => {
        try {
            const response = await googleLoginApi(credential);
            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.error ||
                    "Google authentication failed. Please try again."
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
            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.error ||
                    "Login failed. Please try again."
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
            if (response.data?.token) {
                setAuthToken(response.data.token);
            }
            return response.data.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.error ||
                    "Registration failed. Please try again."
            );
        }
    }
);

// Get current user
export const fetchCurrentUser = createAsyncThunk(
    "auth/fetchCurrentUser",
    async (_, { rejectWithValue }) => {
        try {
            const response = await getCurrentUser();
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
                error.response?.data?.error || "Failed to fetch profile."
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
