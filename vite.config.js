import process from "node:process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Development only: the API this Vite server proxies to. A second local
// instance runs its own API on another port, for example
// API_PROXY_TARGET=http://127.0.0.1:5056 npm run dev -- --port 5174
const apiProxyTarget = process.env.API_PROXY_TARGET || "http://127.0.0.1:5055";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    watch: {
      usePolling: true,
      interval: 1000
    },
    historyApiFallback: true,
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: "dist"
  }
});
