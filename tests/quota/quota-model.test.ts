// Mô hình hiển thị + dựng thử bằng react-dom/server (repo không có jsdom).
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UsageInfo } from "../../src/core/usage";
import { QuotaButton, QuotaCards } from "../../src/renderer/agents/QuotaPanel";
import { buildCards, durationText, resetClock, toneOf, tokenText, windowName } from "../../src/renderer/agents/quota-model";
import { makeTq } from "../../src/renderer/agents/quota-i18n";
import { LangContext, type Lang } from "../../src/renderer/i18n";

const NOW = new Date(2026, 11, 18, 10, 0, 0).getTime(); // 10:00 giờ máy, thứ Sáu
const sec = (ms: number) => Math.floor(ms / 1000);
const vi = makeTq("vi"), en = makeTq("en");
const local = (o: Partial<QuotaLocalView> = {}): QuotaLocalView => ({ today: 1_200_000, h5: 480_000, d7: 9_800_000, cacheRead7d: 5, last: NOW - 1000, ...o });
const quota = (o: { claude?: Partial<QuotaViewData["claude"]>; codex?: Partial<QuotaViewData["codex"]>; scanning?: boolean } = {}): QuotaViewData => ({
  readAt: NOW, scanning: o.scanning ?? false,
  claude: { saved: null, local: null, statusline: { state: "none", hook: false }, ...o.claude },
  codex: { windows: [], local: null, ...o.codex },
});
const claudeLive = (windows: UsageInfo["windows"], updated = NOW - 1000): UsageInfo[] => [{ agent: "claude", windows, updated }];
const build = (usage: UsageInfo[], q: QuotaViewData | null, lang: Lang = "vi") => buildCards({ usage, quota: q, now: NOW, lang, tq: lang === "vi" ? vi : en });
const html = (cards: ReturnType<typeof build>, lang: Lang = "vi") =>
  renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(QuotaCards, { cards, tq: lang === "vi" ? vi : en, lang, busy: false, notice: "", onAction: () => {} })));
const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("hàm thuần", () => {
  it("màu cảnh báo: >= 80% vàng, >= 95% đỏ", () => {
    expect([0, 79.9, 80, 94, 95, 120].map(toneOf)).toEqual(["ok", "ok", "warn", "warn", "hot", "hot"]);
  });
  it("tên cửa sổ", () => {
    expect([300, 1440, 10080, 43200, 120].map((m) => windowName(vi, m))).toEqual(["5 giờ", "Ngày", "Tuần", "Tháng", "2 giờ"]);
    expect(windowName(en, 300)).toBe("5-hour");
  });
  it("thời lượng: 'còn 2 giờ 10 phút'", () => {
    expect(durationText(130, vi)).toBe("2 giờ 10 phút");
    expect(durationText(45, vi)).toBe("45 phút");
    expect(durationText(120, vi)).toBe("2 giờ");
    expect(durationText(3000, vi)).toBe("2 ngày 2 giờ");
    expect(durationText(2880, vi)).toBe("2 ngày");
    expect(durationText(0, vi)).toBe("1 phút");
    expect(durationText(130, en)).toBe("2 h 10 min");
  });
  it("giờ đặt lại: trong ngày chỉ giờ, xa hơn có thứ", () => {
    expect(resetClock(sec(NOW + 2 * 3_600_000), NOW, "vi")).toBe("12:00");
    const wed = new Date(2026, 11, 23, 9, 0, 0).getTime(); // thứ Tư
    expect(resetClock(sec(wed), NOW, "vi")).toBe("thứ Tư 09:00");
    expect(resetClock(sec(wed), NOW, "en")).toBe("wed 09:00");
  });
  it("số token gọn", () => {
    expect(tokenText(1_234_567, "en")).toBe("1.2M");
    expect(tokenText(480_000, "en")).toBe("480K");
    expect(tokenText(0, "en")).toBe("0");
    expect(tokenText(-5, "en")).toBe("0");
    expect(tokenText(1_234_567, "vi")).toBe("1,2 triệu");
    expect(tokenText(480_000, "vi")).toBe("480 nghìn");
  });
});

describe("buildCards: Claude", () => {
  it("có % thật từ status line: thanh 5 giờ + tuần, tên, reset, đầy sau…", () => {
    const cards = build(claudeLive([{ minutes: 10080, used: 30, resetsAt: sec(new Date(2026, 11, 23, 9, 0, 0).getTime()) }, { minutes: 300, used: 83, resetsAt: sec(NOW + 130 * 60_000), fullIn: 40 }]), quota({ claude: { local: local(), statusline: { state: "ours", hook: true } } }));
    const c = cards[0]!;
    expect(c).toMatchObject({ agent: "claude", mode: "exact", stale: false });
    expect(c.bars.map((b) => b.label)).toEqual(["5 giờ", "Tuần"]); // sắp theo độ dài
    expect(c.bars[0]).toMatchObject({ pct: 83, tone: "warn", flag: "Sắp hết", rel: "còn 2 giờ 10 phút", fullIn: "với tốc độ này đầy sau ~40 phút" });
    expect(c.bars[1]).toMatchObject({ pct: 30, tone: "ok", abs: "đặt lại thứ Tư 09:00" });
    expect(c.bars[1]!.flag).toBeUndefined();
    expect(c.tokens).toMatchObject({ empty: false });
    expect(c.action).toBeUndefined();
  });
  it("hết hạn mức (>= 100%): cờ 'Đã hết', không còn 'đầy sau'", () => {
    const c = build(claudeLive([{ minutes: 300, used: 100, resetsAt: sec(NOW + 3600_000), fullIn: 5 }]), quota())[0]!;
    expect(c.bars[0]).toMatchObject({ tone: "hot", flag: "Đã hết" });
    expect(c.bars[0]!.fullIn).toBeUndefined();
    expect(c.bars[0]!.width).toBe(100);
  });
  it("cửa sổ đã qua giờ reset bị bỏ (số cũ không còn đúng)", () => {
    const c = build(claudeLive([{ minutes: 300, used: 90, resetsAt: sec(NOW - 60_000) }]), quota())[0]!;
    expect(c.bars).toEqual([]);
  });
  it("không có số sống thì dùng số đã lưu (sau khi mở lại app), đánh dấu số cũ", () => {
    const old = NOW - 2 * 3_600_000;
    const c = build([], quota({ claude: { saved: { windows: [{ minutes: 300, used: 20, resetsAt: sec(NOW + 3600_000) }], updated: old }, statusline: { state: "chained", hook: true } } }))[0]!;
    expect(c).toMatchObject({ mode: "exact", stale: true, source: "srcSaved", action: "disable" });
    expect(c.bars).toHaveLength(1);
  });
  it("chưa có % nhưng có nhật ký: chế độ ước tính, kèm hướng dẫn (status line riêng → nút nối)", () => {
    const c = build([], quota({ claude: { local: local(), statusline: { state: "foreign", hook: true } } }))[0]!;
    expect(c).toMatchObject({ mode: "estimate", action: "chain" });
    expect(c.hints.map((x) => x.k)).toEqual(["hintClaudeForeign"]);
    expect(c.tokens).toMatchObject({ empty: false });
  });
  it("chưa có gì: nói 'chưa có dữ liệu' kèm hướng dẫn (không im lặng) theo từng trạng thái status line", () => {
    const k = (state: QuotaStatusLineState) => build([], quota({ claude: { statusline: { state, hook: false, message: "lỗi x" } } }))[0]!;
    expect(k("none")).toMatchObject({ mode: "empty", action: "enable" });
    expect(k("none").hints.map((x) => x.k)).toEqual(["hintClaudeNone", "hintClaudeNoLocal"]);
    expect(k("ours")).toMatchObject({ mode: "empty" });
    expect(k("ours").hints[0]!.k).toBe("hintClaudeWait");
    expect(k("chained").action).toBe("disable");
    expect(k("unsupported").hints[0]!.k).toBe("hintClaudeUnsupported");
    expect(k("error").hints[0]).toEqual({ k: "hintClaudeError", vars: { msg: "lỗi x" } });
    const h0 = html(build([], quota()));
    expect(text(h0)).toContain("Chưa có dữ liệu");
  });
  it("chưa có kênh IPC / chưa tải: vẫn có thẻ Claude và Codex với hướng dẫn", () => {
    const cards = build([], null);
    expect(cards.map((c) => c.agent)).toEqual(["claude", "codex"]);
    expect(cards.every((c) => c.hints.length > 0)).toBe(true);
  });
  it("đang quét lần đầu: hiện 'đang tính…' thay vì 0", () => {
    const c = build([], quota({ scanning: true }))[0]!;
    expect(c.tokens).toMatchObject({ today: "đang tính…" });
  });
});

describe("buildCards: Codex (5 giờ + tuần + hôm nay)", () => {
  const codex = (o: Partial<QuotaViewData["codex"]> = {}) => quota({ codex: { windows: [{ minutes: 10080, used: 55, resetsAt: sec(new Date(2026, 11, 23, 9, 0, 0).getTime()) }, { minutes: 300, used: 96, resetsAt: sec(NOW + 40 * 60_000), fullIn: 10 }], local: local(), at: NOW - 60_000, ...o } });
  it("đủ ba thứ: giới hạn 5 giờ, giới hạn tuần, token hôm nay", () => {
    const c = build([], codex())[1]!;
    expect(c).toMatchObject({ agent: "codex", mode: "exact", source: "srcCodex", note: "codexDayNote" });
    expect(c.bars.map((b) => [b.label, b.pct, b.tone])).toEqual([["5 giờ", 96, "hot"], ["Tuần", 55, "ok"]]);
    expect(c.bars[0]).toMatchObject({ flag: "Sắp hết", rel: "còn 40 phút", fullIn: "với tốc độ này đầy sau ~10 phút" });
    expect(c.tokens).toMatchObject({ empty: false });
  });
  it("có cửa sổ nhưng chưa quét xong/không có token: hàng hôm nay là 0 (không biến mất)", () => {
    const c = build([], codex({ local: null }))[1]!;
    expect(c.tokens).toMatchObject({ today: "0", empty: true });
  });
  it("tắt đọc hạn mức Codex trong Cài đặt: nói rõ", () => {
    const c = build([], quota({ codex: { windows: [], disabled: true, local: null } }))[1]!;
    expect(c).toMatchObject({ mode: "off", hints: [{ k: "codexOff" }] });
    expect(text(html([c]))).toContain("Đã tắt đọc hạn mức Codex");
  });
  it("chưa có gì: 'Chưa có dữ liệu' + hướng dẫn", () => {
    const c = build([], quota({ codex: { windows: [], local: null } }))[1]!;
    expect(c.hints[0]!.k).toBe("hintCodexWait");
  });
});

describe("hiển thị (HTML) và truy cập", () => {
  const cards = build(claudeLive([{ minutes: 300, used: 83, resetsAt: sec(NOW + 130 * 60_000), fullIn: 40 }]), quota({ claude: { local: local(), statusline: { state: "chained", hook: true } }, codex: { windows: [{ minutes: 300, used: 10, resetsAt: sec(NOW + 3600_000) }, { minutes: 10080, used: 20 }], local: local(), at: NOW } }));
  it("mỗi thanh là role=meter có tên, min/max/now và aria-valuetext đầy đủ (thanh KHÔNG chỉ dựa vào màu)", () => {
    const s = html(cards);
    const meters = s.match(/<div class="qa-bar"[^>]*>/g)!;
    expect(meters).toHaveLength(3);
    for (const m of meters) for (const a of ['role="meter"', "aria-label=", 'aria-valuemin="0"', 'aria-valuemax="100"', "aria-valuenow=", "aria-valuetext="]) expect(m).toContain(a);
    expect(s).toContain('aria-label="Claude, hạn mức 5 giờ: đã dùng 83%"');
    expect(s).toContain('aria-label="Codex, hạn mức Tuần: đã dùng 20%"');
    expect(s).toContain("đã dùng 83%, còn 2 giờ 10 phút");
    expect(text(s)).toContain("Sắp hết");
  });
  it("vùng có nhãn, tiêu đề 'Hạn mức', hai thẻ, nút hoàn tác cho trạng thái đã nối", () => {
    const s = html(cards);
    expect(s).toContain('aria-label="Hạn mức sử dụng của Claude và Codex"');
    expect(text(s)).toContain("Hạn mức");
    expect(s).toContain('data-agent="claude"');
    expect(s).toContain('data-agent="codex"');
    expect(text(s)).toContain("Tắt / hoàn tác");
    // Gọn: không còn hàng token / dòng cập nhật / ghi chú dài.
    expect(text(s)).not.toContain("Hôm nay");
    expect(text(s)).not.toContain("Token đã dùng");
  });
  it("tiếng Anh đầy đủ (không lẫn tiếng Việt)", () => {
    const en = html(build(claudeLive([{ minutes: 300, used: 83, resetsAt: sec(NOW + 130 * 60_000) }]), quota({ claude: { local: local(), statusline: { state: "ours", hook: true } } }), "en"), "en");
    expect(text(en)).toContain("Usage limits");
    expect(text(en)).toContain("Almost out");
    expect(en).toContain("2 h 10 min left"); // giờ đặt lại nằm trong tooltip/aria, không chiếm chỗ trên giao diện
    expect(text(en)).not.toMatch(/Hạn mức|Sắp hết|còn /);
  });
  it("không có % thật: nói rõ chưa có dữ liệu + nút nối, không vẽ thanh giả", () => {
    const s = html(build([], quota({ claude: { local: local(), statusline: { state: "foreign", hook: true } } })));
    expect(text(s)).toContain("Chưa có dữ liệu");
    expect(text(s)).toContain("Nối status line của bạn…");
    expect(s.match(/data-agent="claude".*?data-agent="codex"/s)![0]).not.toContain('role="meter"'); // không có thanh % giả khi không có số thật
  });
  it("không có chuỗi nào thiếu khóa i18n (khóa trần lộ ra giao diện)", () => {
    const all = [...cards, ...build([], quota({ claude: { statusline: { state: "none", hook: false } } })), ...build([], null)];
    for (const lang of ["vi", "en"] as const) expect(text(html(all, lang))).not.toMatch(/\b(hint[A-Z]\w+|tok[A-Z]\w+|badge[A-Z]\w+|act[A-Z]\w+|codexOff|noData)\b/);
  });
});

describe("QuotaButton: icon nhỏ thay cho khối lớn", () => {
  const btn = (cards: ReturnType<typeof build>, open = false) => renderToStaticMarkup(h(QuotaButton, { cards, tq: vi, open, controls: "q", onToggle: () => {} }));
  it("màu theo mức cao nhất, nhãn đọc nói đủ, sắp hết có chữ chứ không chỉ màu", () => {
    const s = btn(build(claudeLive([{ minutes: 300, used: 83, resetsAt: sec(NOW + 3_600_000) }, { minutes: 10080, used: 20, resetsAt: sec(NOW + 86_400_000) }] as never), null));
    expect(s).toContain("qa-toggle warn");
    expect(s).toContain("Claude đã dùng 83% (Sắp hết)");
    expect(s).toContain('aria-expanded="false"');
  });
  it("chưa có số: vòng trống, vẫn có nhãn", () => {
    const s = btn(build([], null), true);
    expect(s).toContain("qa-toggle none"); expect(s).not.toContain("qa-r-fg"); expect(s).toContain('aria-expanded="true"');
    expect(s).toMatch(/aria-label="Hạn mức\. .+"/);
  });
});
