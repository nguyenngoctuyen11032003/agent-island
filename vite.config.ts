import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { basename, resolve } from "node:path";
import { buildCsp } from "./src/main/security/csp";

/**
 * CSP theo chế độ (M10 / 14.6): các tệp HTML nguồn KHÔNG tự mang CSP. `vite build` gắn CSP chặt (không unsafe-inline cho script, không localhost:5173);
 * `vite` (dev) gắn CSP dev (nới đúng cho máy chủ vite + React Fast Refresh). Nguồn duy nhất của chuỗi CSP: src/main/security/csp.ts.
 */
function islandCsp(): Plugin {
  let dev = false;
  return {
    name: "island-csp",
    configResolved(cfg) { dev = cfg.command === "serve"; },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const page = basename(ctx.filename ?? ctx.path ?? "");
        const content = buildCsp(dev ? "dev" : "prod", { media: !/^(launcher|cu-pointer|venom-overlay|symbi-overlay)\.html$/i.test(page) });
        return [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" }];
      },
    },
  };
}

export default defineConfig({
  root: "src/renderer",
  base: "./",
  plugins: [react(), islandCsp()],
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    rollupOptions: { input: { index: resolve(__dirname, "src/renderer/index.html"), settings: resolve(__dirname, "src/renderer/settings.html"), launcher: resolve(__dirname, "src/renderer/launcher.html"), cuPointer: resolve(__dirname, "src/renderer/cu-pointer.html"), symbiOverlay: resolve(__dirname, "src/renderer/symbi-overlay.html"), venomOverlay: resolve(__dirname, "src/renderer/venom-overlay.html") } },
  },
  server: { port: 5173, strictPort: true },
});
