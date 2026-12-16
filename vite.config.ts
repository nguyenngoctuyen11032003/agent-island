import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  root: "src/renderer",
  base: "./",
  plugins: [react()],
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    rollupOptions: { input: { index: resolve(__dirname, "src/renderer/index.html"), settings: resolve(__dirname, "src/renderer/settings.html"), launcher: resolve(__dirname, "src/renderer/launcher.html") } },
  },
  server: { port: 5173, strictPort: true },
});
