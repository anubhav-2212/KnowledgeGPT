import React, { Suspense, lazy, useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { Loader2 } from "lucide-react";
import { fetchCurrentUser } from "./store/thunks/auth.thunks";
import { ProtectedRoute, PublicRoute } from "./components/auth/ProtectedRoute";

// Route-level code splitting so users only download the active page chunk
const Home = lazy(() => import("./pages/Home"));
const KnowledgeBase = lazy(() => import("./pages/KnowledgeBase"));
const KnowledgeBaseDetails = lazy(() => import("./pages/KnowledgeBaseDetails"));
const Chat = lazy(() => import("./pages/Chat"));
const AuthPage = lazy(() => import("./pages/AuthPage"));

const PageLoader = () => (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <Loader2 className="w-7 h-7 animate-spin text-[#3B82C4]" />
    </div>
);

const App = () => {
    const dispatch = useDispatch();

    useEffect(() => {
        dispatch(fetchCurrentUser());
    }, [dispatch]);

    return (
        <Suspense fallback={<PageLoader />}>
            <Routes>
            {/* -------------------------------- */}
            {/* Authentication (Public Only) */}
            {/* -------------------------------- */}
            <Route
                path="/auth"
                element={
                    <PublicRoute>
                        <AuthPage />
                    </PublicRoute>
                }
            />

            {/* -------------------------------- */}
            {/* Main Application (Protected) */}
            {/* -------------------------------- */}
            <Route
                path="/"
                element={
                    <ProtectedRoute>
                        <Home />
                    </ProtectedRoute>
                }
            />
            <Route
                path="/knowledge-base"
                element={
                    <ProtectedRoute>
                        <KnowledgeBase />
                    </ProtectedRoute>
                }
            />
            <Route
                path="/knowledge-base/:id"
                element={
                    <ProtectedRoute>
                        <KnowledgeBaseDetails />
                    </ProtectedRoute>
                }
            />
            <Route
                path="/chat"
                element={
                    <ProtectedRoute>
                        <Chat />
                    </ProtectedRoute>
                }
            />
            <Route
                path="/chat/:id"
                element={
                    <ProtectedRoute>
                        <Chat />
                    </ProtectedRoute>
                }
            />

            {/* -------------------------------- */}
            {/* Fallback */}
            {/* -------------------------------- */}
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
    );
};

export default App;