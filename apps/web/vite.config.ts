import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import process from "node:process";
import { fileURLToPath } from "node:url";

// The backend and web app share one local port in production. In dev/preview, Vite proxies
// API traffic to the backend so the browser stays same-origin (cookies included).
const backendPort = process.env.QUERYDECK_PORT ?? "3101";
const apiTarget = process.env.VITE_API_TARGET ?? `http://127.0.0.1:${backendPort}`;

const proxy = {
  "/api": { target: apiTarget },
  "/health": { target: apiTarget },
  "/mcp-health": { target: apiTarget },
  "/mcp": { target: apiTarget },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {

    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@ui": fileURLToPath(new URL("../../packages/ui/src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    proxy,
  },
});
