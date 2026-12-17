import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseReminder, type ParseResult } from "../../src/core/rmd-parse";
import type { RmdAddResult, RmdListResult, StoredReminder } from "../../src/core/rmd-types";
import { loadPreview, saveSetting, submitText } from "../../src/renderer/remind/actions";
import type { RmdApi } from "../../src/renderer/remind/api";
import dict, { makeTr } from "../../src/renderer/remind/i18n";
import { firedRowOf, previewOf, rowOf } from "../../src/renderer/remind/model";
import { RemindSettings } from "../../src/renderer/remind/RemindSettings";
import { RemindersView, type RemindersViewProps } from "../../src/renderer/remind/RemindersView";
import { MIN, T0, Z, at } from "./rig";

const tv = makeTr("vi"), te = makeTr("en");
const NOW = T0;
const parse = (s: string): ParseResult => parseReminder(s, { now: NOW, zone: Z });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const rem = (o: Partial<StoredReminder> & { id: string }): StoredReminder => ({ text: "uống thuốc", trigger: { kind: "time", at: NOW + 30 * MIN }, createdAt: NOW, ...o });
const list = (o: Partial<RmdListResult> = {}): RmdListResult => ({ pending: [], fired: [], enabled: true, appsEnabled: true, ...o });
const noop = () => {};
const view = (p: Partial<RemindersViewProps> = {}, lang: "vi" | "en" = "vi") =>
  renderToStaticMarkup(h(RemindersView, { t: lang === "vi" ? tv : te, lang, now: NOW, zone: Z, status: "ready", list: list(), text: "", preview: null, busy: false, message: null, onText: noop, onSubmit: noop, onCancel: noop, onSnooze: noop, onRetry: noop, ...p }));

function fakeApi(o: Partial<RmdApi> = {}): RmdApi & { calls: Array<[string, unknown[]]> } {
  const calls: Array<[string, unknown[]]> = [];
  const rec = <T,>(n: string, v: T) => (...a: unknown[]) => { calls.push([n, a]); return v; };
  return {
    calls,
    list: rec("list", Promise.resolve(list())), add: rec("add", Promise.resolve<RmdAddResult>({ ok: false, code: "invalid", message: { vi: "x", en: "x" } })),
    cancel: rec("cancel", Promise.resolve({ ok: true })), snooze: rec("snooze", Promise.resolve({ ok: true })), parse: rec("parse", Promise.resolve(parse("sau 5 phút"))),
    onChanged: () => noop, onFired: () => noop, ...o,
  } as never;
}

describe("i18n remind", () => {
  it("vi và en cùng bộ khóa, không rỗng, cùng biến {…}", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k, v] of Object.entries(dict.vi)) {
      const e = (dict.en as Record<string, string>)[k] as string;
      expect(v.length, k).toBeGreaterThan(1); expect(e.length, k).toBeGreaterThan(1);
      expect(vars(e), k).toEqual(vars(v));
    }
  });
});

describe("mô hình hiển thị", () => {
  it("previewOf: nhắc theo giờ (vi/en), kèm còn bao lâu", () => {
    const v = previewOf(parse("nhắc tôi 3 giờ chiều gọi khách"), NOW, Z, "vi", tv);
    expect(v).toMatchObject({ ok: true, headline: "Sẽ nhắc lúc hôm nay 15:00", eta: "còn 5 giờ", content: "Nội dung: “gọi khách”", confidence: "high", needsConfirm: false, notes: [] });
    const e = previewOf(parse("remind me at 5pm"), NOW, Z, "en", te);
    expect(e).toMatchObject({ ok: true, headline: "Will remind today 5:00 PM", eta: "in 7 h" });
  });
  it("previewOf: lặp, ứng dụng, mơ hồ, lỗi", () => {
    expect(previewOf(parse("mỗi ngày 7h"), NOW, Z, "vi", tv)).toMatchObject({ headline: "Sẽ nhắc lúc ngày mai 07:00, lặp mỗi ngày" });
    expect(previewOf(parse("nhắc khi tôi mở VS Code"), NOW, Z, "vi", tv)).toMatchObject({ headline: "Sẽ nhắc khi bạn mở VS Code", eta: "" });
    const amb = previewOf(parse("nhắc tôi 7h họp"), NOW, Z, "vi", tv);
    expect(amb).toMatchObject({ ok: true, needsConfirm: true, confidence: "medium", confidenceLabel: "Cần kiểm tra" });
    if (amb.ok) expect(amb.notes[0]).toMatch(/sáng hay chiều/);
    const bad = previewOf(parse("nhắc khi tôi đến công ty"), NOW, Z, "vi", tv);
    expect(bad).toMatchObject({ ok: false, title: "Chưa đặt được lời nhắc này" });
    if (!bad.ok) expect(bad.message).toMatch(/không nhắc theo vị trí/);
  });
  it("rowOf / firedRowOf", () => {
    expect(rowOf(rem({ id: "a" }), NOW, Z, "vi", tv)).toMatchObject({ when: "hôm nay 10:30", eta: "còn 30 phút", app: false });
    expect(rowOf(rem({ id: "a", repeat: "weekdays", trigger: { kind: "time", at: at(2026, 12, 18, 8, 30) } }), NOW, Z, "vi", tv).when).toBe("ngày mai 08:30, các ngày trong tuần");
    expect(rowOf(rem({ id: "a", trigger: { kind: "app", app: "ms-teams.exe" }, snoozeUntil: NOW + 5 * MIN }), NOW, Z, "vi", tv)).toMatchObject({ when: "Khi mở Teams", app: true, snoozed: "hoãn tới hôm nay 10:05" });
    expect(firedRowOf(rem({ id: "a", firedAt: NOW - 60 * MIN }), NOW, Z, "vi", tv)).toMatchObject({ when: "Đã nhắc lúc hôm nay 09:00", eta: "" });
  });
});

describe("RemindersView (render tĩnh)", () => {
  it("trạng thái rỗng: gợi ý gõ, hai danh sách rỗng, câu nói về quyền riêng tư", () => {
    const t = text(view());
    expect(t).toContain("Gõ câu nhắc để xem trước.");
    expect(t).toContain("Chưa có lời nhắc nào đang chờ.");
    expect(t).toContain("Chưa có lời nhắc nào đã bắn.");
    expect(t).toContain("chỉ dò tên tiến trình đang chạy, không dùng vị trí");
  });
  it("ô nhập có nhãn, nút đặt nhắc bị vô hiệu khi trống", () => {
    const html = view();
    expect(html).toMatch(/<label[^>]*>Câu nhắc<\/label>/);
    expect(html).toMatch(/<input[^>]*maxLength="500"|<input[^>]*maxlength="500"/i);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });
  it("danh sách chờ: nội dung, giờ, còn bao lâu, nút hoãn và hủy có nhãn đọc đầy đủ", () => {
    const html = view({ list: list({ pending: [rem({ id: "a" }), rem({ id: "b", text: "mở app", trigger: { kind: "app", app: "excel.exe" } })] }) });
    const t = text(html);
    expect(t).toContain("uống thuốc"); expect(t).toContain("hôm nay 10:30"); expect(t).toContain("còn 30 phút"); expect(t).toContain("Khi mở Excel");
    expect(html).toContain('aria-label="Hủy lời nhắc “uống thuốc”"');
    expect(html).toContain('aria-label="Hoãn “uống thuốc” Hoãn 10 phút"');
    expect(html).toContain('aria-label="Hoãn “mở app” Hoãn 1 giờ"');
  });
  it("danh sách đã nhắc: có nhắc lại và xóa; tối đa 10 dòng", () => {
    const fired = Array.from({ length: 14 }, (_, i) => rem({ id: `f${i}`, text: `đã ${i}`, firedAt: NOW - i * MIN }));
    const html = view({ list: list({ fired }) });
    expect(html.match(/rmd-item-done/g)?.length).toBe(10);
    expect(html).toContain("Nhắc lại sau 10 phút");
    expect(text(html)).toContain("Đã nhắc lúc hôm nay 10:00");
  });
  it("xem trước chắc chắn: nút thường; cần kiểm tra: nút xác nhận + ghi chú + gợi ý", () => {
    const ok = view({ text: "nhắc tôi 3 giờ chiều gọi khách", preview: previewOf(parse("nhắc tôi 3 giờ chiều gọi khách"), NOW, Z, "vi", tv) });
    expect(text(ok)).toContain("Sẽ nhắc lúc hôm nay 15:00"); expect(text(ok)).toContain("Đặt nhắc"); expect(text(ok)).not.toContain("Đúng, đặt nhắc");
    const amb = view({ text: "nhắc tôi 7h họp", preview: previewOf(parse("nhắc tôi 7h họp"), NOW, Z, "vi", tv) });
    expect(text(amb)).toContain("Đúng, đặt nhắc");
    expect(text(amb)).toContain("Mình chưa chắc đã hiểu đúng");
    expect(text(amb)).toContain("Chưa nói sáng hay chiều".replace("Chưa", "chưa")) ;
    expect(amb).toContain('aria-label="Lưu ý"');
  });
  it("xem trước lỗi (vị trí): vai trò alert, nút đặt nhắc bị vô hiệu", () => {
    const html = view({ text: "nhắc tôi khi tôi đến công ty", preview: previewOf(parse("nhắc tôi khi tôi đến công ty"), NOW, Z, "vi", tv) });
    expect(html).toMatch(/role="alert"/);
    expect(text(html)).toContain("không nhắc theo vị trí");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });
  it("cài đặt tắt: biểu ngữ báo; tắt riêng nhắc ứng dụng: biểu ngữ thông tin", () => {
    expect(text(view({ list: list({ enabled: false }) }))).toContain("Lời nhắc đang tắt trong Cài đặt");
    expect(text(view({ list: list({ appsEnabled: false }) }))).toContain("Nhắc theo ứng dụng đang tắt");
  });
  it("đang tải / lỗi tải có nút thử lại / bản tiếng Anh", () => {
    expect(view({ status: "loading", list: null })).toContain('aria-label="Đang tải lời nhắc…"');
    const err = view({ status: "error", list: null });
    expect(text(err)).toContain("Không tải được danh sách lời nhắc"); expect(text(err)).toContain("Thử lại");
    const en = text(view({ list: list({ pending: [rem({ id: "a", text: "call" })] }) }, "en"));
    expect(en).toContain("Waiting"); expect(en).toContain("today 10:30 AM"); expect(en).toContain("Cancel");
  });
});

describe("RemindSettings (render tĩnh)", () => {
  const settings = (o: Partial<{ remindersEnabled: boolean; appReminders: boolean }> = {}) => ({ remindersEnabled: true, appReminders: true, ...o });
  const render = (vi: boolean, s = settings()) => renderToStaticMarkup(h(RemindSettings, { vi, settings: s, onSettings: noop }));
  it("hai công tắc có nhãn, giải thích 'chỉ tên tiến trình, không vị trí'", () => {
    const html = render(true);
    expect(html.match(/role="switch"/g)?.length).toBe(2);
    expect(html).toContain('aria-label="Bật lời nhắc"'); expect(html).toContain('aria-label="Nhắc theo ứng dụng"');
    expect(text(html)).toContain("Chỉ so tên tiến trình đang chạy");
    expect(text(html)).toContain("không dùng vị trí");
    expect(html.match(/aria-checked="true"/g)?.length).toBe(2);
  });
  it("tắt nhắc: công tắc ứng dụng bị vô hiệu; tắt ứng dụng: aria-checked=false; tiếng Anh", () => {
    const off = render(true, settings({ remindersEnabled: false }));
    expect(off).toMatch(/aria-label="Nhắc theo ứng dụng"[^>]*disabled|disabled[^>]*aria-label="Nhắc theo ứng dụng"/);
    expect(render(true, settings({ appReminders: false })).match(/aria-checked="false"/g)?.length).toBe(1);
    const en = text(render(false));
    expect(en).toContain("Enable reminders"); expect(en).toContain("never location".replace("never ", "no ")); expect(en).toContain("no location");
  });
  it("thiếu trường trong cài đặt thì coi là bật (mặc định)", () => {
    const html = renderToStaticMarkup(h(RemindSettings, { vi: true, settings: {} as never, onSettings: noop }));
    expect(html.match(/aria-checked="true"/g)?.length).toBe(2);
  });
});

describe("hành động (cầu IPC giả)", () => {
  const ui = { now: NOW, zone: Z, lang: "vi" as const, t: tv };
  const added = (r: StoredReminder): RmdAddResult => ({ ok: true, reminder: r });

  it("submitText: thành công → thông báo 'Đã đặt nhắc: …'; gửi câu đã cắt khoảng trắng và cờ xác nhận", async () => {
    const api = fakeApi({ add: async (...a) => { (api.calls as unknown[]).push(["add", a]); return added(rem({ id: "n", trigger: { kind: "time", at: at(2026, 12, 17, 15) } })); } });
    const out = await submitText(api, "  nhắc tôi 3 giờ chiều  ", false, ui);
    expect(out).toEqual({ kind: "added", message: "Đã đặt nhắc: hôm nay 15:00." });
    expect(api.calls.find((c) => c[0] === "add")?.[1]).toEqual(["nhắc tôi 3 giờ chiều", { confirm: false }]);
    expect((await submitText(fakeApi({ add: async () => added(rem({ id: "n", trigger: { kind: "app", app: "code.exe" } })) }), "x", true, ui))).toEqual({ kind: "added", message: "Đã đặt nhắc: Khi mở VS Code." });
  });
  it("submitText: main đòi xác nhận → trả lại bản xem trước; lỗi → thông báo theo ngôn ngữ; rỗng → bỏ qua; IPC ném lỗi → thông báo chung", async () => {
    const parsed = parse("nhắc tôi 7h họp");
    const need = await submitText(fakeApi({ add: async () => ({ ok: false, code: "needs-confirm", message: { vi: "a", en: "b" }, parsed: parsed.ok ? parsed : undefined }) }), "nhắc tôi 7h họp", false, ui);
    expect(need).toMatchObject({ kind: "confirm", preview: { ok: true, needsConfirm: true } });
    expect(await submitText(fakeApi({ add: async () => ({ ok: false, code: "location", message: { vi: "Không dùng vị trí", en: "No location" } }) }), "x", false, ui)).toEqual({ kind: "error", message: "Không dùng vị trí" });
    expect(await submitText(fakeApi({ add: async () => ({ ok: false, code: "location", message: { vi: "Không dùng vị trí", en: "No location" } }) }), "x", false, { ...ui, lang: "en", t: te })).toEqual({ kind: "error", message: "No location" });
    expect(await submitText(fakeApi(), "   ", false, ui)).toEqual({ kind: "skip" });
    expect(await submitText(fakeApi({ add: async () => { throw new Error("ipc"); } }), "x", false, ui)).toEqual({ kind: "error", message: "Không đặt được lời nhắc. Hãy thử lại." });
  });
  it("loadPreview: gọi parse; lỗi IPC → thẻ lỗi, không ném", async () => {
    expect(await loadPreview(fakeApi(), "sau 5 phút", ui)).toMatchObject({ ok: true });
    expect(await loadPreview(fakeApi({ parse: async () => { throw new Error("x"); } }), "x", ui)).toMatchObject({ ok: false });
  });
  it("saveSetting", async () => {
    expect(await saveSetting(async () => {}, { a: 1 })).toBe(true);
    expect(await saveSetting(() => { throw new Error("x"); }, {})).toBe(false);
    expect(await saveSetting(async () => { throw new Error("x"); }, {})).toBe(false);
    let got: unknown; await saveSetting((p) => { got = p; }, { remindersEnabled: false });
    expect(got).toEqual({ remindersEnabled: false });
  });
});

describe("CSS remind.css", () => {
  const css = readFileSync(join(__dirname, "..", "..", "src", "renderer", "styles", "remind.css"), "utf8");
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  it("không màu cứng, không px viết cứng, mọi lớp có tiền tố rmd-", () => {
    expect(code).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/);
    expect(code).not.toMatch(/\d\s*px\b/);
    const classes = [...code.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1] as string);
    expect(classes.length).toBeGreaterThan(10);
    for (const c of classes) expect(c.startsWith("rmd-"), c).toBe(true);
  });
  it("không animate thuộc tính nặng; có nhánh giảm chuyển động và forced-colors", () => {
    expect(code).not.toMatch(/transition:[^;]*\b(width|height|top|left|margin)\b/);
    expect(code).toMatch(/prefers-reduced-motion/); expect(code).toMatch(/forced-colors/);
  });
});
