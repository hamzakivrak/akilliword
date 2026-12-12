import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;

// base "./" => GitHub Pages (alt dizin), Tauri ve yerel açılış için aynı çıktı çalışır.
export default defineConfig({
  base: "./",
  plugins: [react()],
  clearScreen: false,
  build: { chunkSizeWarningLimit: 2500, target: "es2021" },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
