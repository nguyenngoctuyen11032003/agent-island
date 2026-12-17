// M10 / 14.6: CSP chặt cho bản đóng gói, nới đúng cho dev. Chạy vite THẬT (build vào thư mục tạm + máy chủ ở chế độ middleware, không mở cổng).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, createServer, type ViteDevServer } from "vite";
import { buildCsp, CSP_DEV, CSP_HEADER_EXTRA, CSP_PROD } from "../../src/main/security/csp";

const ROOT = resolve(__dirname, "../..");
const CONFIG = join(ROOT, "vite.config.ts");
const PAGES = ["index.html", "settings.html", "launcher.html"];

/** Lấy nội dung CSP của thẻ <meta> (đã giải mã &#39;). */
function cspOf(html: string): string {
  const m = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i.exec(html);
  expect(m, "thiếu <meta CSP>").not.toBeNull();
  return m![1]!.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}
const directive = (csp: string, name: string) => csp.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + " ") || s === name);

describe("csp.ts (hàm thuần)", () => {
  it("bản prod: không unsafe-inline/unsafe-eval cho script, không localhost, đủ các chỉ thị chặn", () => {
    const script = directive(CSP_PROD, "script-src")!;
    expect(script).toBe("script-src 'self'");
    expect(CSP_PROD).not.toMatch(/localhost|5173|ws:|unsafe-eval|\*|https?:\/\//);
    expect(directive(CSP_PROD, "connect-src")).toBe("connect-src 'self'");
    for (const d of ["object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'"]) expect(CSP_PROD.split("; ")).toContain(d);
    expect(directive(CSP_PROD, "default-src")).toBe("default-src 'self'");
  });
  it("style-src giữ 'unsafe-inline' (lý do ở csp.ts) nhưng KHÔNG ở script-src", () => {
    expect(directive(CSP_PROD, "style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(directive(CSP_PROD, "script-src")).not.toContain("unsafe-inline");
  });
  it("bản dev nới đúng cho vite và không hơn", () => {
    expect(directive(CSP_DEV, "script-src")).toBe("script-src 'self' 'unsafe-inline' http://localhost:5173");
    expect(directive(CSP_DEV, "connect-src")).toBe("connect-src 'self' ws://localhost:5173 http://localhost:5173");
    expect(CSP_DEV).not.toMatch(/unsafe-eval/);
    expect(CSP_DEV).toContain("object-src 'none'");
  });
  it("launcher không cần media; frame-ancestors chỉ ở tiêu đề HTTP (không hợp lệ trong <meta>)", () => {
    expect(buildCsp("prod", { media: false })).not.toContain("media-src");
    expect(buildCsp("prod")).toContain("media-src 'self' blob:");
    expect(CSP_PROD).not.toContain("frame-ancestors");
    expect(CSP_HEADER_EXTRA).toBe("frame-ancestors 'none'");
  });
  it("tệp HTML nguồn không tự mang CSP (plugin gắn theo chế độ) và không nhúng localhost", () => {
    for (const p of PAGES) {
      const h = readFileSync(join(ROOT, "src/renderer", p), "utf8");
      expect(h, p).not.toMatch(/Content-Security-Policy/i);
      expect(h, p).not.toMatch(/localhost|unsafe-inline|<script(?![^>]*\bsrc=)/i);
    }
  });
});

describe("vite build THẬT: HTML đóng gói", () => {
  let out = "";
  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), "ai-csp-build-"));
    await build({ configFile: CONFIG, logLevel: "silent", build: { outDir: out, emptyOutDir: true, write: true } });
  }, 120_000);
  afterAll(() => { if (out) rmSync(out, { recursive: true, force: true }); });

  it("mỗi trang có CSP bản prod đúng từng chữ (launcher: không media-src)", () => {
    for (const p of PAGES) {
      const csp = cspOf(readFileSync(join(out, p), "utf8"));
      expect(csp, p).toBe(buildCsp("prod", { media: p !== "launcher.html" }));
    }
  });

  it("trang build KHÔNG có script nội tuyến, không localhost, không unsafe-eval, mọi <script> là tệp cùng nguồn", () => {
    for (const p of PAGES) {
      const html = readFileSync(join(out, p), "utf8");
      const csp = cspOf(html);
      expect(csp, p).not.toMatch(/localhost|5173|unsafe-eval/);
      expect(directive(csp, "script-src")!, p).not.toContain("unsafe-inline");
      const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
      expect(scripts.length, p).toBeGreaterThan(0);
      for (const s of scripts) {
        expect(s[1], `${p}: script phải có src`).toMatch(/\bsrc="\.\/assets\/[^"]+"/);
        expect(s[2]!.trim(), `${p}: không script nội tuyến`).toBe("");
      }
      expect(html, p).not.toMatch(/\son(click|load|error)\s*=/i);
    }
  });

  it("gói JS không chứa eval/new Function (thứ khiến phải mở 'unsafe-eval')", () => {
    const assets = readdirSync(join(out, "assets")).filter((n) => n.endsWith(".js"));
    expect(assets.length).toBeGreaterThan(0);
    for (const a of assets) {
      const js = readFileSync(join(out, "assets", a), "utf8");
      expect(js, a).not.toMatch(/\beval\s*\(/);
      expect(js, a).not.toMatch(/\bnew Function\s*\(/);
    }
  });
});

describe("vite dev: CSP nới đúng chỗ", () => {
  let server: ViteDevServer | undefined;
  beforeAll(async () => { server = await createServer({ configFile: CONFIG, logLevel: "silent", server: { middlewareMode: true } }); }, 60_000);
  afterAll(async () => { await server?.close(); });

  it("dev: CSP dev (script nội tuyến + localhost:5173 cho React Fast Refresh), mọi trang", async () => {
    for (const p of PAGES) {
      const raw = readFileSync(join(ROOT, "src/renderer", p), "utf8");
      const html = await server!.transformIndexHtml("/" + p, raw);
      expect(cspOf(html), p).toBe(buildCsp("dev", { media: p !== "launcher.html" }));
    }
  });

  it("dev thật sự cần unsafe-inline: vite chèn script nội tuyến (làm rõ vì sao prod khác dev)", async () => {
    const html = await server!.transformIndexHtml("/index.html", readFileSync(join(ROOT, "src/renderer/index.html"), "utf8"));
    expect([...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].some((m) => m[1]!.trim().length > 0)).toBe(true);
  });
});
