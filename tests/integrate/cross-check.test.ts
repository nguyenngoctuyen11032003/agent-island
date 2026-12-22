// Kiểm tra chéo sau tích hợp (Prompt I mục 3): trùng kênh IPC, trùng namespace cài đặt, xung đột CSS giữa file
// của tính năng và file lõi, mức ưu tiên arbiter hợp lệ, và chuỗi giao diện còn nói "đang chờ tích hợp".
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAMESPACES } from "../../src/renderer/i18n";
import { FRAGMENTS } from "../../src/main/settings-fragments";
import { DEFAULT_HOTKEYS, sameAccelerator } from "../../src/core/hotkey";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
function walk(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel, ext));
    else if (ext.test(name)) out.push(rel);
  }
  return out;
}
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("kiểm tra chéo sau tích hợp", () => {
  it("không kênh IPC nào được đăng ký hai lần ở main", () => {
    const seen = new Map<string, string[]>();
    const re = /\b(?:h|handle|on)\(\s*"([a-z][a-z0-9-]*:[a-z0-9:-]+)"/g;
    for (const f of walk("src/main", /\.ts$/)) {
      for (const m of read(f).matchAll(re)) seen.set(m[1]!, [...(seen.get(m[1]!) ?? []), f]);
    }
    // CHAT_CHANNELS (đăng ký qua hằng ở features/providers.ts) không được trùng kênh viết tay.
    for (const ch of Object.values(read("src/core/provider-types.ts").match(/CHAT_CHANNELS = \{[\s\S]*?\n\}/)![0].matchAll(/"(chat:[a-z-]+)"/g)).map((m) => m[1]!)) {
      if (["chat:regenerate", "chat:set-model", "chat:models", "chat:providers"].includes(ch)) seen.set(ch, [...(seen.get(ch) ?? []), "features/providers.ts"]);
    }
    expect(seen.size).toBeGreaterThan(50);
    expect([...seen].filter(([, fs]) => fs.length > 1)).toEqual([]);
  });

  it("mỗi namespace cài đặt chỉ có một mảnh", () => {
    const ns = FRAGMENTS.map((f) => f.ns);
    expect(new Set(ns).size).toBe(ns.length);
  });

  it("lớp CSS cấp đầu của tính năng không trùng lớp trong CSS lõi", () => {
    const core = walk("src/renderer", /\.css$/).filter((f) => !f.includes("/styles/") && !/\/(island-compact|live-look)\.css$/.test(f)).map((f) => stripCss(read(f)));
    // island-compact.css (hệ kích thước gọn của khung bung) và live-look.css (ngôn ngữ hình ảnh) là lớp chồng nạp SAU CSS tính năng, giống a11y.css: CỐ Ý nhắm vào lớp tính năng.
    // .srow.cal-s-row: cố ý tinh chỉnh dòng Cài đặt, luôn đi kèm lớp cal-s-*.
    // card-box/err/ai-card: pages-layout.css (ux-layout-pages) CỐ Ý tinh chỉnh bố cục trang ngoài island (làm phẳng thẻ lồng thẻ ở trang Cập nhật, icon+chữ của .err; ai-card chỉ nằm trong :not()).
    // dock/stage (dock.css: dock cuộn ngang, chỉ đổi bố cục .dock) và pill (roster.css: .pill.still tạm dừng vòng xoay chip): CỐ Ý tinh chỉnh lớp lõi, đi kèm lớp con riêng.
    const allowed = new Set(["srow", "iv-frame", "iv-bg", "card-box", "err", "ai-card", "dock", "stage", "pill"]); // iv-*: island.css bổ sung lớp của IslandFrame đã nối (A1-01)
    const clashes: string[] = [];
    for (const f of walk("src/renderer/styles", /\.css$/)) {
      // a11y.css là lớp chồng xuyên suốt (forced-colors, focus-visible, giảm chuyển động) nên CỐ Ý nhắm vào lớp lõi.
      if (f.endsWith("/a11y.css")) continue;
      const tops = new Set([...stripCss(read(f)).matchAll(/(?:^|[,}])\s*\.([a-zA-Z][\w-]*)/gm)].map((m) => m[1]!));
      for (const c of tops) {
        if (allowed.has(c)) continue;
        if (core.some((s) => new RegExp(`\\.${c}(?![\\w-])`).test(s))) clashes.push(`${f}: .${c}`);
      }
    }
    expect(clashes).toEqual([]);
  });

  it("phím tắt toàn cục mặc định không nuốt phím trong app (Ctrl+/ chọn model, Ctrl+Shift+M đọc chính tả)", () => {
    const inApp = ["CommandOrControl+/", "CommandOrControl+Shift+M"];
    const globals = Object.values(DEFAULT_HOTKEYS).filter(Boolean);
    expect(globals.filter((g) => inApp.some((k) => sameAccelerator(g, k)))).toEqual([]);
  });

  it("mọi mức ưu tiên gửi vào arbiter nằm trong 0–4", () => {
    const bad: string[] = [];
    for (const f of walk("src/main", /\.ts$/)) {
      for (const m of read(f).matchAll(/priority:\s*(\d+)/g)) if (Number(m[1]) > 4) bad.push(`${f}: ${m[1]}`);
    }
    expect(bad).toEqual([]);
  });

  it("không chuỗi giao diện nào còn nói tính năng đang chờ người tích hợp", () => {
    const stale = /người tích hợp|integration step/i;
    const hits = Object.entries(NAMESPACES).flatMap(([ns, d]) =>
      Object.entries({ ...d.vi, ...Object.fromEntries(Object.entries(d.en).map(([k, v]) => [`${k}(en)`, v])) })
        .filter(([, v]) => stale.test(String(v))).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });
});
