// M10 / 14.6: webPreferences của MỌI BrowserWindow. Quét mã: không cửa sổ nào thiếu cờ an toàn hoặc đặt cờ nguy hiểm.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { insecurePrefs, SECURE_FLAGS, secureWebPreferences } from "../../src/main/security/web-prefs";

const SRC = resolve(__dirname, "../../src");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(n)) out.push(p); }
  return out;
}
const rel = (p: string) => relative(resolve(__dirname, "../.."), p).replace(/\\/g, "/");
const files = walk(SRC);
const text = new Map(files.map((f) => [rel(f), readFileSync(f, "utf8")]));

/** Cửa sổ chưa chuyển sang secureWebPreferences (file thuộc vùng khác, người tích hợp sẽ đổi): phải có ĐỦ cờ an toàn dạng chữ. Danh sách này chỉ được co lại. */
const LEGACY_LITERAL = new Set<string>();

describe("secureWebPreferences", () => {
  it("luôn có đủ cờ an toàn, và extra không ghi đè được cờ nguy hiểm", () => {
    const p = secureWebPreferences({ preload: "x.js", backgroundThrottling: false });
    expect(insecurePrefs(p)).toEqual([]);
    expect(p).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, nodeIntegrationInSubFrames: false, experimentalFeatures: false });
    const evilExtra = { preload: "x.js", nodeIntegration: true, sandbox: false, contextIsolation: false, webSecurity: false, webviewTag: true, allowRunningInsecureContent: true, experimentalFeatures: true, nodeIntegrationInSubFrames: true } as never;
    expect(insecurePrefs(secureWebPreferences(evilExtra))).toEqual([]);
    expect(p.preload).toBe("x.js");
    expect(p.backgroundThrottling).toBe(false);
  });
  it("insecurePrefs bắt từng cờ sai", () => {
    for (const k of Object.keys(SECURE_FLAGS)) {
      const cur = (SECURE_FLAGS as Record<string, unknown>)[k];
      const bad = { ...secureWebPreferences(), [k]: typeof cur === "boolean" ? !cur : "x" };
      expect(insecurePrefs(bad as never), k).toContain(k);
    }
    expect(insecurePrefs({})).toContain("sandbox");
    expect(insecurePrefs(undefined).length).toBeGreaterThan(5);
  });
});

describe("quét mã: mọi new BrowserWindow", () => {
  const wins: { file: string; block: string }[] = [];
  for (const [f, t] of text) {
    if (f.startsWith("src/renderer/")) continue;
    let i = t.indexOf("new BrowserWindow(");
    while (i >= 0) {
      let depth = 0, j = i + "new BrowserWindow".length;
      for (; j < t.length; j++) { if (t[j] === "(") depth++; else if (t[j] === ")") { depth--; if (depth === 0) break; } }
      wins.push({ file: f, block: t.slice(i, j + 1) });
      i = t.indexOf("new BrowserWindow(", j);
    }
  }

  it("tìm thấy cả 6 cửa sổ của app (island, Cài đặt, launcher, con trỏ của điều khiển máy và hai lớp phủ venom, thú cưng) và không thêm cửa sổ lạ", () => {
    expect(wins.map((w) => w.file).sort()).toEqual(["src/main/cu/pointer-window.ts", "src/main/launcher.ts", "src/main/symbi/window.ts", "src/main/venom/overlay-window.ts", "src/main/window.ts", "src/main/window.ts"]);
  });

  it("mỗi cửa sổ dùng secureWebPreferences(...) hoặc (ngoại lệ có tên) literal đủ cờ", () => {
    for (const w of wins) {
      if (/webPreferences:\s*secureWebPreferences\(/.test(w.block)) continue;
      expect(LEGACY_LITERAL.has(w.file), `${w.file}: webPreferences phải đi qua secureWebPreferences()`).toBe(true);
      expect(w.block, `${w.file} literal`).toMatch(/contextIsolation:\s*true/);
      expect(w.block, `${w.file} literal`).toMatch(/sandbox:\s*true/);
    }
  });

  it("không cửa sổ nào đặt cờ nguy hiểm", () => {
    for (const w of wins) {
      expect(w.block, w.file).not.toMatch(/nodeIntegration\s*:\s*true/);
      expect(w.block, w.file).not.toMatch(/nodeIntegrationInSubFrames\s*:\s*true/);
      expect(w.block, w.file).not.toMatch(/contextIsolation\s*:\s*false/);
      expect(w.block, w.file).not.toMatch(/sandbox\s*:\s*false/);
      expect(w.block, w.file).not.toMatch(/webSecurity\s*:\s*false/);
      expect(w.block, w.file).not.toMatch(/allowRunningInsecureContent\s*:\s*true/);
      expect(w.block, w.file).not.toMatch(/webviewTag\s*:\s*true/);
      expect(w.block, w.file).not.toMatch(/experimentalFeatures\s*:\s*true/);
      expect(w.block, w.file).not.toMatch(/enableRemoteModule/);
    }
  });

  it("toàn bộ mã nguồn: không có cờ nguy hiểm ở bất kỳ đâu, không BrowserView/WebContentsView/<webview>", () => {
    for (const [f, t] of text) {
      if (f.startsWith("src/main/security/")) continue; // chính danh sách cờ nằm ở đây
      expect(t, f).not.toMatch(/(nodeIntegration|nodeIntegrationInSubFrames|nodeIntegrationInWorker|allowRunningInsecureContent|webviewTag|experimentalFeatures)\s*:\s*true/);
      expect(t, f).not.toMatch(/(contextIsolation|sandbox|webSecurity)\s*:\s*false/);
      expect(t, f).not.toMatch(/\bnew (BrowserView|WebContentsView)\(/);
      expect(t, f).not.toMatch(/<webview\b/);
      expect(t, f).not.toMatch(/\bremote\.require|@electron\/remote/);
    }
  });

  it("preload chỉ import 'electron' (điều kiện để sandbox: true dùng được cho mọi cửa sổ)", () => {
    const pre = text.get("src/main/preload.ts")!;
    const imports = [...pre.matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports).toEqual(["electron"]);
    expect(pre).not.toMatch(/require\(/);
  });
});
