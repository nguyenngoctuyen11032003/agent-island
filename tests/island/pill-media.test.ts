// Nút ⏯ ⏭ trên viên thuốc phải bấm một lần là ăn: luôn nằm sẵn một chỗ (rê chuột không làm xê dịch), bấm không làm co vùng bấm,
// bấm vào khe giữa hai nút không mở island, và island không tự bung khi người dùng còn đang nhắm nút.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Activity } from "../../src/core/activity";
import { MEDIA_HOVER_MS } from "../../src/renderer/live-motion";
import { MediaSlot, Pill } from "../../src/renderer/Pill";

// useLiveMotion đọc document ngay lúc vẽ.
vi.stubGlobal("document", { hidden: false, visibilityState: "visible", documentElement: { dataset: {}, getAttribute: () => null }, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} });

const media = { title: "Bài hát", artist: "Ca sĩ", status: "Playing" as const };
const playing = { moduleId: "media", key: "now", summary: { icon: "music", text: "Bài hát", tone: "info" }, data: media } as unknown as Activity;
const timer = { moduleId: "pomodoro", key: "t", summary: { icon: "timer", text: "24:00", tone: "info" } } as unknown as Activity;
const html = (primary: Activity, secondary?: Activity) =>
  renderToStaticMarkup(createElement(Pill, { arb: { primary, secondary, overflow: 0 } as never, sessions: [], dnd: false, now: 0, onOpen: () => {}, media: media as never }));
const css = readFileSync(join(__dirname, "..", "..", "src/renderer/island.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\r/g, "");

describe("nút nhạc trên viên thuốc", () => {
  const slot = (open: boolean) => renderToStaticMarkup(createElement(MediaSlot, { m: media as never, open, playing: true, busy: false, vol: false, onPeek: () => {}, onToggle: () => {}, onNext: () => {} }));
  it("bình thường chỉ có sóng âm, không chừa chỗ trống cho nút; đúng một ô ở cả khi nhạc là hoạt động chính lẫn phụ", () => {
    for (const out of [html(playing), html(playing, timer), html(timer, playing)]) {
      expect(out.match(/class="pm-slot/g)).toHaveLength(1);
      expect(out).not.toContain("pm-btn");
    }
    expect(css).not.toMatch(/\.pm-slot[^{]*\{[^}]*(min-)?width:/);
  });
  it("trỏ vào sóng thì hai nút trượt ra thay chỗ sóng, không tooltip hệ thống che lên", () => {
    const out = slot(true);
    expect(out.match(/class="pm-btn/g)).toHaveLength(2);
    expect(out).not.toContain("pm-idle");
    expect(out).not.toMatch(/class="pm-btn[^>]*title=/);
    expect(slot(false)).toContain("pm-idle");
    expect(css).toMatch(/\.pm-ctrls\s*\{[^}]*animation:\s*pm-roll/);
  });
  it("nhấn nút không co vùng bấm: nút không transform, viên thuốc không thu nhỏ khi nhấn trong ô nhạc", () => {
    expect(css).not.toMatch(/\.pm-btn:active\s*\{[^}]*transform/);
    expect(css).toMatch(/button\.pill:active:not\(:has\(\.pm-slot:active\)\)\s*\{/);
  });
  it("đợi đủ lâu rồi mới tự bung để còn kịp nhắm nút", () => {
    // Nhanh nhưng vẫn lâu hơn một lần lướt ngang giữa hai sự kiện chuột (Pill gia hạn mỗi 100 ms).
    expect(MEDIA_HOVER_MS).toBeGreaterThanOrEqual(250);
    expect(MEDIA_HOVER_MS).toBeLessThanOrEqual(400);
  });
});
