/**
 * Root application component.
 *
 * Provides the AuthContext (JWT token state) and defines client-side routes.
 * Protected routes redirect to /login when no token is present.
 *
 * Route map:
 *   /login  → <Login />
 *   /           → <Rca />        (requires auth; landing screen)
 *   /data-chat  → <Dashboard />  (requires auth; natural-language data chat)
 *   *           → redirect to /
 *
 * Not /chat or /rca/...: nginx proxies those prefixes to the API.
 */

import React, { Component, createContext, useCallback, useContext, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import { getAuthToken, setAuthToken } from "./api/client";
import { readStoredToken, TOKEN_STORAGE_KEY } from "./api/session";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import Rca from "./pages/Rca";
import { ThemeProvider } from "./theme";

// ─────────────────────────────────────────────────────────────────────────────
// Auth context
// ─────────────────────────────────────────────────────────────────────────────

interface AuthContextValue {
  token: string | null;
  login: (token: string) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue>({
  token: null,
  login: () => {},
  logout: () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [token, setToken] = useState<string | null>(() => getAuthToken());

  // Follow sign-in and sign-out in other tabs.
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== TOKEN_STORAGE_KEY && event.key !== null) return;
      const stored = readStoredToken();
      setAuthToken(stored);
      setToken(stored);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const login = useCallback((newToken: string) => {
    setToken(newToken);
    setAuthToken(newToken);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setAuthToken(null);
    // TODO: optionally call DELETE /auth/token or clear server-side session
  }, []);

  return (
    <AuthContext.Provider value={{ token, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Protected route wrapper
// ─────────────────────────────────────────────────────────────────────────────

function ProtectedRoute({ children }: { children: React.JSX.Element }): React.JSX.Element {
  const { token } = useAuth();
  const location = useLocation();
  if (!token) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return children;
}

// ─────────────────────────────────────────────────────────────────────────────
// Error boundary: a render crash shows a message instead of a blank page
// ─────────────────────────────────────────────────────────────────────────────

class ErrorBoundary extends Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  render(): React.ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 32, color: "var(--color-text-primary)", fontFamily: "inherit" }}>
        <h2>Something went wrong</h2>
        <p style={{ color: "var(--color-text-muted)" }}>{this.state.error.message}</p>
        <button onClick={() => window.location.assign("/")}>Reload</button>
      </div>
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// App
// ─────────────────────────────────────────────────────────────────────────────

export default function App(): React.JSX.Element {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ErrorBoundary>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Rca />
              </ProtectedRoute>
            }
          />
          <Route
            path="/data-chat"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ErrorBoundary>
      </AuthProvider>
    </ThemeProvider>
  );
}
