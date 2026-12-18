/**
 * Bộ gõ (IME, Prompt 16.4): trong lúc đang soạn chữ, ô tìm kiếm không phát giá trị, phím Enter của bộ gõ không bị coi là "gửi".
 * Kiểm: máy trạng thái thuần `design/search.ts`, helper `i18n/ime.ts`, và một bộ đếm (ratchet) các chỗ còn xử lý Enter không chặn IME.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SEARCH_IDLE, searchStep, type SearchEvent, type SearchState } from "../../src/renderer/design/search";
import { isImeKey, isRealKey } from "../../src/renderer/i18n/ime";
import { shouldFilter } from "../../src/renderer/settings-ui-search";

/** Chạy một chuỗi sự kiện, trả các giá trị đã phát ra cho cha. */
function run(events: SearchEvent[]): string[] {
  let st: SearchState = SEARCH_IDLE;
  const out: string[] = [];
  for (const ev of events) { const r = searchStep(st, ev); st = r.state; if (r.emit !== undefined) out.push(r.emit); }
  return out;
}

describe("ô tìm kiếm không phát giá trị giữa lúc soạn (máy trạng thái thuần)", () => {
  it("Telex: d → dd(đ) → đi: chỉ phát khi chốt, không lọc theo chữ dở dang", () => {
    expect(run([
      { kind: "compositionstart" },
      { kind: "input", value: "d", isComposing: true },
      { kind: "input", value: "đ", isComposing: true },
      { kind: "input", value: "đi", isComposing: true },
      { kind: "compositionend", value: "đi" },
    ])).toEqual(["đi"]);
  });
  it("gõ thường (không IME): phát mỗi lần đổi", () => {
    expect(run([{ kind: "input", value: "a" }, { kind: "input", value: "ab" }])).toEqual(["a", "ab"]);
  });
  it("Chromium bắn `input` với isComposing=true TRƯỚC compositionstart (hoặc không bắn start): vẫn không phát", () => {
    expect(run([{ kind: "input", value: "n", isComposing: true }, { kind: "input", value: "ng", isComposing: true }])).toEqual([]);
  });
  it("hai lần soạn liên tiếp (pinyin/kana): mỗi lần chốt phát đúng một giá trị", () => {
    expect(run([
      { kind: "compositionstart" }, { kind: "input", value: "ni", isComposing: true }, { kind: "compositionend", value: "你" },
      { kind: "compositionstart" }, { kind: "input", value: "你hao", isComposing: true }, { kind: "compositionend", value: "你好" },
    ])).toEqual(["你", "你好"]);
  });
  it("xóa (Esc/nút ×) giữa lúc đang soạn: thoát chế độ soạn và phát chuỗi rỗng; gõ tiếp phát bình thường", () => {
    expect(run([{ kind: "compositionstart" }, { kind: "input", value: "x", isComposing: true }, { kind: "clear" }, { kind: "input", value: "y" }])).toEqual(["", "y"]);
  });
  it("Cài đặt: shouldFilter chỉ lọc khi không soạn", () => {
    expect(shouldFilter(true)).toBe(false);
    expect(shouldFilter(false)).toBe(true);
  });
});

describe("isImeKey / isRealKey", () => {
  it("nhận ra phím do bộ gõ xử lý ở mọi dạng sự kiện", () => {
    expect(isImeKey({ isComposing: true })).toBe(true);
    expect(isImeKey({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeKey({ keyCode: 229 })).toBe(true);
    expect(isImeKey({ nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeKey({ key: "Process" })).toBe(true);
    expect(isImeKey({ key: "Enter", isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKey({})).toBe(false);
  });
  it("Enter chốt chữ của bộ gõ KHÔNG phải hành động gửi; Enter thật thì có", () => {
    expect(isRealKey({ key: "Enter", isComposing: true, keyCode: 229 })).toBe(false);
    expect(isRealKey({ key: "Enter", keyCode: 13 })).toBe(true);
    expect(isRealKey({ key: "Escape", keyCode: 27 }, "Escape")).toBe(true);
    expect(isRealKey({ key: "Escape", isComposing: true }, "Escape")).toBe(false);
  });
});

// ---------------------------------------------------------------- bộ đếm (ratchet): Enter không chặn IME

const ROOT = join(__dirname, "..", "..");
function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) yield* walk(p); else if (/\.tsx$/.test(p)) yield p; }
}
/** Dòng xử lý `key === "Enter"` mà trong dòng đó và 2 dòng trước không có dấu hiệu chặn IME. */
function unguardedEnter(src: string): number {
  const lines = src.split("\n");
  let n = 0;
  lines.forEach((l, i) => {
    if (!/key\s*===\s*["']Enter["']/.test(l)) return;
    const around = lines.slice(Math.max(0, i - 2), i + 1).join("\n");
    if (/isComposing|composing|isImeKey|isRealKey|keyCode\s*===\s*229|isComposing\(/.test(around)) return;
    n++;
  });
  return n;
}
const baseline = JSON.parse(readFileSync(join(__dirname, "ime-baseline.json"), "utf8")) as { files: Record<string, number> };
const found: Record<string, number> = {};
for (const f of walk(join(ROOT, "src", "renderer"))) { const k = unguardedEnter(readFileSync(f, "utf8")); if (k) found[relative(ROOT, f).split("\\").join("/")] = k; }

describe("phím Enter trong ô nhập phải chặn bộ gõ (mức nền chỉ được giảm)", () => {
  it("không tệp nào có thêm chỗ xử lý Enter thiếu chặn IME; tệp thuộc vùng Gói 12 sạch", () => {
    const worse = Object.entries(found).filter(([f, n]) => n > (baseline.files[f] ?? 0)).map(([f, n]) => `${f}: ${n} (cho phép ${baseline.files[f] ?? 0})`);
    expect(worse).toEqual([]);
    expect(Object.keys(found).filter((f) => f.startsWith("src/renderer/onboarding/") || f === "src/renderer/Onboarding.tsx")).toEqual([]);
  });
  it("mức nền không ghi tệp đã sạch (giữ bảng gọn)", () => {
    expect(Object.entries(baseline.files).filter(([f, n]) => (found[f] ?? 0) < n).map(([f]) => f)).toEqual([]);
  });
});
