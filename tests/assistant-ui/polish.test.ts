import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../src/core/chat-types";
import { chatReducer, initialChat, type UiMessage } from "../../src/renderer/assistant/chat-state";
import { widthChanged } from "../../src/renderer/assistant/compose-keys";
import { popMaxHeight } from "../../src/renderer/assistant/models";
import { nearBottom, STICK_PX } from "../../src/renderer/assistant/scroll";
import assistantI18n from "../../src/renderer/i18n/assistant";
import modelsI18n from "../../src/renderer/i18n/models";

describe("cuộn khung tin nhắn", () => {
  it("chỉ bám đáy khi người dùng đang ở (gần) đáy", () => {
    expect(nearBottom(1000, 800, 200)).toBe(true); // đúng đáy
    expect(nearBottom(1000, 800 - (STICK_PX - 1), 200)).toBe(true); // lệch dưới ngưỡng
    expect(nearBottom(1000, 800 - STICK_PX, 200)).toBe(false); // đã cuộn lên đọc
    expect(nearBottom(1000, 0, 200)).toBe(false);
  });
  it("nội dung ngắn hơn khung luôn tính là ở đáy", () => {
    expect(nearBottom(120, 0, 248)).toBe(true);
  });
});

describe("ô nhập đo lại chiều cao khi đổi chiều rộng", () => {
  it("bỏ qua sai số dưới 1px, nhận thay đổi thật", () => {
    expect(widthChanged(300, 300)).toBe(false);
    expect(widthChanged(300, 300.4)).toBe(false);
    expect(widthChanged(40, 300)).toBe(true); // island vừa mở ra
    expect(widthChanged(440, 300)).toBe(true); // tắt khung rộng
  });
});

describe("popover chọn model", () => {
  it("cao theo chỗ trống dưới nút, kẹp [150, 420]", () => {
    expect(popMaxHeight(305)).toBe(299);
    expect(popMaxHeight(80)).toBe(150);
    expect(popMaxHeight(900)).toBe(420);
  });
});

describe("mở lại hội thoại có tin lỗi", () => {
  const load = (messages: ChatMessage[]) => chatReducer(initialChat, { type: "load", conv: { id: "c", messages } }).msgs as UiMessage[];
  it("đoán lại mã lỗi từ thông điệp đã lưu (mã không được lưu) để thẻ lỗi có đúng nút khắc phục", () => {
    const msgs = load([
      { id: "u", role: "user", content: "chào", ts: 1 },
      { id: "a", role: "assistant", content: "Invalid API key · Please run /login", ts: 2, error: true },
      { id: "b", role: "assistant", content: "rate limit exceeded (429)", ts: 3, error: true },
      { id: "c", role: "assistant", content: "boom", ts: 4, error: true },
    ]);
    expect(msgs.map((m) => m.errorCode)).toEqual([undefined, "not_logged_in", "rate_limited", "failed"]);
  });
  it("không đụng tin thường, kể cả khi nội dung nhắc tới lỗi", () => {
    const m: ChatMessage = { id: "a", role: "assistant", content: "Lỗi 429 nghĩa là rate limit.", ts: 2 };
    expect(load([m])[0]).toBe(m);
  });
});

describe("chữ giao diện của tab Trợ lý", () => {
  const flat = (o: Record<string, unknown>) => Object.values(o).filter((v): v is string => typeof v === "string");
  it.each([["assistant", assistantI18n], ["models", modelsI18n]] as const)("%s: vi và en cùng bộ khóa, không dùng gạch dài", (_n, ns) => {
    const { vi, en } = ns as unknown as { vi: Record<string, string>; en: Record<string, string> };
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const s of [...flat(vi), ...flat(en)]) expect(s).not.toContain("—");
  });
});

describe("assistant.css giữ cửa sổ vẽ bằng CPU nhẹ", () => {
  const css = readFileSync(join(__dirname, "..", "..", "src", "renderer", "styles", "assistant.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("hoạt ảnh lặp dùng steps() đủ dày để mượt (≥ 12 nấc mỗi đoạn) mà không chạy tự do theo màn hình 120–165 Hz", () => {
    const loops = [...css.matchAll(/animation\s*:[^;{}]*\binfinite\b[^;{}]*/g)].map((m) => m[0]);
    expect(loops.length).toBeGreaterThan(0);
    for (const a of loops) expect(Number(a.match(/steps\((\d+)/)?.[1] ?? 0), a).toBeGreaterThanOrEqual(12);
  });
  it("keyframe chỉ đổi transform / opacity / visibility", () => {
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) {
      const props = [...m[2]!.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
      for (const p of props) expect(["transform", "opacity", "visibility"], `${m[1]}: ${p}`).toContain(p);
    }
  });
  it("không dùng blur / backdrop-filter; nền popover/ngăn kéo/nút xuống cuối là bề mặt ĐẶC của token (không trong suốt)", () => {
    expect(css).not.toMatch(/backdrop-filter|filter\s*:\s*blur/);
    for (const sel of [".aix-pop", ".aix-drawer", ".aix-jump"]) {
      const rule = css.match(new RegExp(`\\${sel} \\{[^}]*\\}`))?.[0] ?? "";
      expect(rule, sel).toMatch(/background: var\(--ai-surface-[123]\);/); // token đặc, không color-mix/rgba
    }
  });
  it("không còn màu viết cứng ngoài khối cú pháp code / nhận diện nhà cung cấp (--aix-syn-*, --aix-brand-*)", () => {
    const lines = css.split("\n").filter((l) => !/--aix-(syn|brand)-/.test(l));
    expect(lines.join("\n")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
  it("không còn biến chủ đề cũ (--fg/--mut/--card/--wait/--done); --accent chỉ xuất hiện trong định nghĩa --aix-accent", () => {
    expect(css).not.toMatch(/var\(--(fg|mut|card|wait|done)\b/);
    expect([...css.matchAll(/var\(--accent\b[^)]*\)/g)].length).toBe(1);
  });
  it("chỉ animate transform/opacity (transition không có background/color/width/height/margin)", () => {
    for (const m of css.matchAll(/transition\s*:([^;{}]+)/g)) {
      const props = m[1]!.split(",").map((x) => x.trim().split(/\s+/)[0]);
      for (const p of props) expect(["transform", "opacity", "none"], m[0]).toContain(p);
    }
  });
  it("có nhánh giảm chuyển động (hệ thống + html[data-motion]) và forced-colors", () => {
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("html[data-motion=\"reduced\"]");
    expect(css).toContain("forced-colors: active");
  });
});
