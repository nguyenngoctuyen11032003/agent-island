import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalZone } from "../../src/core/quick-clocks";
import { clockText } from "../../src/renderer/agents/board/model";
import { resetClock, tokenText } from "../../src/renderer/agents/quota-model";
import { formatWhen } from "../../src/renderer/notes/model";
import { dueLabel, timeLabel } from "../../src/renderer/tasks/model";

// Dựng Intl.* tốn 0,1–0,5 ms mỗi lần (gấp 3–4 trên máy yếu); hàng danh sách phải dùng lại bộ định dạng. Hồ sơ CPU 2026-12-23: mở 100 việc mất 181 ms ở dueLabel.
const NOW = new Date(2026, 11, 23, 12, 0).getTime();
const t = ((k: string) => k) as never;
const DTF = Intl.DateTimeFormat, NF = Intl.NumberFormat;
afterEach(() => { vi.restoreAllMocks(); });

describe("bộ định dạng Intl được dùng lại", () => {
  it("chữ in ra giống hệt cách dựng mới mỗi lần", () => {
    for (const lang of ["vi", "en"] as const) {
      const loc = lang === "vi" ? "vi-VN" : "en-US", far = new Date(2027, 2, 5, 17, 5).getTime(), near = new Date(2026, 11, 29).getTime();
      const time = new DTF(loc, { hour: "2-digit", minute: "2-digit", hour12: lang === "en" }).format(far);
      expect(dueLabel(far, NOW, lang, t)).toBe(`${new DTF(loc, { weekday: "short", day: "numeric", month: "numeric", year: "numeric" }).format(far)} ${time}`);
      expect(dueLabel(near, NOW, lang, t)).toBe(new DTF(loc, { weekday: "short", day: "numeric", month: "numeric" }).format(near));
      expect(timeLabel(far, lang)).toBe(time);
      expect(clockText(far, lang)).toBe(new Date(far).toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }));
      expect(tokenText(1_234_567, lang)).toBe(new NF(loc, { notation: "compact", compactDisplay: lang === "vi" ? "long" : "short", maximumFractionDigits: 1 }).format(1_234_567));
      expect(resetClock(near / 1000, NOW, lang).toLowerCase()).toContain(new DTF(loc, { weekday: lang === "vi" ? "long" : "short" }).format(near).toLowerCase());
      expect(formatWhen(near, lang, NOW)).toBe(new DTF(loc, { dateStyle: "short", timeStyle: "short" }).format(near));
      expect(formatWhen(NOW, lang, NOW)).toBe(new DTF(loc, { timeStyle: "short" }).format(NOW));
    }
  });
  it("vẽ lại 200 hàng không dựng thêm bộ định dạng nào", () => {
    const row = (i: number) => { dueLabel(NOW + (3 + i % 40) * 86_400_000 + i * 60_000, NOW, "vi", t); clockText(NOW + i * 60_000, "vi"); tokenText(1000 * i, "vi"); resetClock(NOW / 1000 + 5 * 86_400, NOW, "vi"); formatWhen(NOW - i * 86_400_000, "vi", NOW); };
    for (let i = 0; i < 50; i++) row(i);
    const d = vi.spyOn(Intl, "DateTimeFormat"), n = vi.spyOn(Intl, "NumberFormat");
    for (let i = 0; i < 200; i++) row(i);
    expect(d).not.toHaveBeenCalled(); expect(n).not.toHaveBeenCalled();
  });
  it("kiểm múi giờ mặc định lúc nạp cài đặt không dựng Intl.DateTimeFormat (nạp ICU ~25 ms trước khi island hiện)", () => {
    const d = vi.spyOn(Intl, "DateTimeFormat");
    expect(["Asia/Ho_Chi_Minh", "asia/ho_chi_minh", "Asia/Tokyo", "America/New_York", "Europe/London", "UTC"].map(canonicalZone)).toEqual(["Asia/Ho_Chi_Minh", "Asia/Ho_Chi_Minh", "Asia/Tokyo", "America/New_York", "Europe/London", "UTC"]);
    expect(d).not.toHaveBeenCalled();
  });
});
