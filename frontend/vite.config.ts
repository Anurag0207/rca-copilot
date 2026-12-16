/**
 * Vite configuration for RCA Copilot frontend.
 *
 * Dev server proxies /api/* to the FastAPI backend so that CORS is not
 * an issue during local development. In production, the reverse proxy
 * (nginx) handles this routing.
 */

import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Backend runs under `uvicorn --reload`, which kills and restarts the Python
// process on every file change. If the proxy reuses a pooled keep-alive
// socket to the old (now-dead) process, the request hangs on a socket that
// will never respond and Vite eventually answers the browser with a bare
// 504 — before the new backend process ever sees the request (no backend
// log line is emitted). `agent: false` disables connection pooling so every
// proxied request opens a fresh socket instead of risking a stale one.
const backendProxy = { target: "http://localhost:8000", changeOrigin: true, agent: false as const };

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
  server: {
    port: 5173,
    proxy: {
      // Forward /auth, /chat, /output and the RCA API requests to the FastAPI backend
      "/auth": backendProxy,
      "/chat": backendProxy,
      "/output": backendProxy,
      "/health": backendProxy,
      // Only the RCA API paths: bare /rca is the React page.
      "^/rca/(analyze|analyses|connectors)": backendProxy,
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
