import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_TASKS_SETTINGS, type TaskItem } from "../../src/core/m8-types";
import type { SourceStatus } from "../../src/core/task-source";
import { createTaskApi, parseList, parseReply, parseSources } from "../../src/renderer/tasks/api";
import { dict, makeTk } from "../../src/renderer/tasks/i18n";
import { dueLabel, statusLine } from "../../src/renderer/tasks/model";
import { TasksSettings } from "../../src/renderer/tasks/TasksSettings";
import { TasksView, type TasksViewProps } from "../../src/renderer/tasks/TasksView";

const at = (d: number, hh = 0, mi = 0) => new Date(2026, 11, d, hh, mi).getTime();
const NOW = at(17, 10);
const vi_ = makeTk("vi"), en = makeTk("en");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const T = (id: string, o: Partial<TaskItem> = {}): TaskItem => ({ id, source: "local", title: id, done: false, createdAt: 1, updatedAt: 1, ...o });

const noop = () => {};
function view(over: Partial<TasksViewProps> = {}, lang: "vi" | "en" = "vi"): string {
  const props: TasksViewProps = { t: makeTk(lang), lang, now: NOW, status: "ready", tasks: [], sources: [], draft: "", onDraft: noop, onAdd: noop, onEditStart: noop, onEditText: noop, onEditSave: noop, onEditCancel: noop, onToggle: noop, onRemove: noop, onRetry: noop, onSync: noop, ...over };
  return renderToStaticMarkup(h(TasksView, props));
}

describe("i18n", () => {
  it("vi và en cùng bộ khóa, không chuỗi rỗng, cùng biến {…}", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const k of Object.keys(dict.vi) as Array<keyof typeof dict.vi>) {
      expect(dict.vi[k].trim().length, k).toBeGreaterThan(0);
      expect(dict.en[k].trim().length, k).toBeGreaterThan(0);
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(vars(dict.en[k]), k).toBe(vars(dict.vi[k]));
    }
  });
  it("thay biến; khóa lạ trả về chính nó", () => {
    expect(vi_("markDone", { title: "A" })).toBe("Đánh dấu xong: A");
    expect(en("markDone", { title: "A" })).toBe("Mark done: A");
    expect(vi_("nope" as never)).toBe("nope");
  });
});

describe("dueLabel", () => {
  it("hạn chỉ-ngày: hôm nay / ngày mai / hôm qua / ngày khác; có giờ thì kèm giờ", () => {
    expect(dueLabel(undefined, NOW, "vi", vi_)).toBeNull();
    expect(dueLabel(at(17), NOW, "vi", vi_)).toBe("Hôm nay");
    expect(dueLabel(at(18), NOW, "vi", vi_)).toBe("Ngày mai");
    expect(dueLabel(at(16), NOW, "en", en)).toBe("Yesterday");
    expect(dueLabel(at(17, 17, 30), NOW, "vi", vi_)).toBe("Hôm nay 17:30");
    expect(dueLabel(at(18, 9), NOW, "en", en)).toMatch(/^Tomorrow 09:00\s?AM$/);
    expect(dueLabel(at(25), NOW, "vi", vi_)).toMatch(/25/);
  });
});

describe("statusLine: chỉ dẫn đăng nhập / cấp quyền theo từng trạng thái", () => {
  const S = (state: SourceStatus["state"], o: Partial<SourceStatus> = {}): SourceStatus => ({ source: "google", enabled: true, state, syncing: false, count: 3, ...o });
  it("mọi trạng thái có dòng chữ không rỗng ở cả hai ngôn ngữ; trạng thái cần xử lý kèm chỉ dẫn", () => {
    for (const st of ["off", "idle", "ok", "read-only", "needs-login", "forbidden", "rate-limited", "error"] as const) {
      for (const lang of ["vi", "en"] as const) expect(statusLine(S(st, { lastSyncAt: NOW, detail: "http-500" }), makeTk(lang), lang).text.length).toBeGreaterThan(0);
    }
    expect(statusLine(S("needs-login"), vi_, "vi").fix).toContain("Google Tasks");
    expect(statusLine(S("forbidden"), vi_, "vi").fix).toContain("tasks.readonly");
    expect(statusLine(S("forbidden", { source: "microsoft" }), en, "en").fix).toContain("Tasks.Read");
    expect(statusLine(S("read-only", { source: "microsoft" }), en, "en").fix).toContain("Tasks.ReadWrite");
    expect(statusLine(S("read-only"), vi_, "vi").fix).toContain("tasks");
    expect(statusLine(S("ok", { lastSyncAt: at(17, 9, 5) }), vi_, "vi").text).toMatch(/09:05.*3 việc/);
    expect(statusLine(S("rate-limited", { retryAfterMs: 90_000 }), vi_, "vi").text).toContain("2 phút");
    expect(statusLine(S("error", { detail: "http-503" }), vi_, "vi").text).toContain("http-503");
    expect(statusLine(S("ok", { lastSyncAt: NOW }), vi_, "vi").fix).toBeUndefined();
  });
});

describe("TasksView", () => {
  const tasks = [
    T("Nộp thuế", { due: at(15) }), T("Họp 17h", { due: at(17, 17) }), T("Chuẩn bị tuần sau", { due: at(21) }), T("Dọn bàn"), T("Đã gửi", { done: true }),
    T("Việc Google", { source: "google", remoteId: "L|a" }), T("Gắn lịch", { calendarEventId: "EV" }), T("Gắn focus", { calendarEventId: "focus:S" }),
  ];
  it("nhóm theo hạn đúng thứ tự, mỗi nhóm có tiêu đề (h4) và số lượng", () => {
    const html = view({ tasks });
    const order = ["Quá hạn", "Hôm nay", "Sắp tới", "Không có hạn", "Đã xong"].map((s) => html.indexOf(`>${s}<`));
    expect(order.every((x) => x > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('role="group" aria-label="Danh sách việc cần làm"');
  });
  it("hàng việc: checkbox có aria-checked và nhãn đầy đủ; xong thì 'Mở lại'", () => {
    const html = view({ tasks });
    expect(html).toContain('role="checkbox" aria-checked="false" class="tsk-check" aria-label="Đánh dấu xong: Nộp thuế"');
    expect(html).toContain('aria-checked="true" class="tsk-check" aria-label="Mở lại: Đã gửi"');
  });
  it("nút 'Bắt đầu tập trung' chỉ có khi truyền onFocus và việc chưa xong; nút icon luôn có aria-label", () => {
    expect(view({ tasks })).not.toContain("Bắt đầu tập trung");
    const html = view({ tasks, onFocus: noop });
    expect(html).toContain('aria-label="Bắt đầu tập trung cho: Nộp thuế"');
    expect(html).not.toContain("Bắt đầu tập trung cho: Đã gửi");
    for (const m of html.matchAll(/<button\b[^>]*>/g)) expect(m[0], m[0]).toMatch(/aria-label="[^"]+"|type="submit"/);
    for (const m of html.matchAll(/<button\b[^>]*aria-label="([^"]+)"[^>]*title="([^"]+)"/g)) expect(m[1]).toBe(m[2]);
  });
  it("huy hiệu nguồn ngoài và liên kết sự kiện/focus; hạn quá hạn được đánh dấu bằng lớp + chữ", () => {
    const html = view({ tasks });
    expect(html).toContain("Google Tasks");
    expect(html).toContain("Gắn với sự kiện lịch");
    expect(html).toContain("Gắn với phiên tập trung");
    expect(html).toMatch(/tsk-due is-overdue">Hôm kia|tsk-due is-overdue">/);
    expect(html).toContain("chỉ bị xóa trên máy này");
  });
  it("ô thêm nhanh có nhãn + gợi ý; nút Thêm bị khóa khi ô rỗng", () => {
    const html = view();
    expect(html).toContain('aria-label="Thêm việc nhanh"');
    expect(html).toContain('aria-describedby="tsk-hint"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="submit"|<button[^>]*type="submit"[^>]*disabled=""/);
    expect(view({ draft: "mua sữa" })).not.toMatch(/disabled=""[^>]*><span class="ai-btn-label">Thêm/);
  });
  it("trạng thái: đang tải, lỗi (có thử lại), rỗng", () => {
    expect(view({ status: "loading" })).toContain('aria-busy="true"');
    const err = view({ status: "error" });
    expect(err).toContain('role="alert"');
    expect(err).toContain("Thử lại");
    const empty = view();
    expect(text(empty)).toContain("Chưa có việc nào");
    expect(empty).not.toContain("tsk-groups");
  });
  it("khối đồng bộ chỉ hiện khi có nguồn bật; hiện trạng thái và nút Đồng bộ ngay", () => {
    expect(view()).not.toContain("tsk-sync");
    const html = view({ sources: [{ source: "google", enabled: true, state: "ok", syncing: false, count: 2, lastSyncAt: at(17, 9, 5) }, { source: "microsoft", enabled: false, state: "off", syncing: false, count: 0 }] });
    expect(html).toContain("tsk-sync");
    expect(html).toContain("Google Tasks");
    expect(html).not.toContain("Microsoft To Do");
    expect(html).toContain('aria-label="Đồng bộ ngay"');
    expect(view({ sources: [{ source: "google", enabled: true, state: "idle", syncing: true, count: 0 }] })).toContain('aria-label="Đang đồng bộ…"');
  });
  it("đang sửa: hiện ô nhập có nhãn, nút Lưu/Hủy; Lưu khóa khi rỗng", () => {
    const html = view({ tasks: [T("a")], editing: { id: "a", text: "" } });
    expect(html).toContain('aria-label="Tiêu đề việc"');
    expect(html).toContain("Hủy");
    expect(html).toMatch(/disabled=""[^>]*><span class="ai-btn-label">Lưu/);
  });
  it("tiêu đề chứa HTML được thoát ký tự; tiêu đề rỗng (nguồn ngoài) hiện '(không tiêu đề)'", () => {
    const html = view({ tasks: [T("x", { title: "<img src=x onerror=alert(1)>" }), T("y", { title: "", source: "google", remoteId: "L|y" })] });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("(không tiêu đề)");
  });
  it("tiếng Anh", () => {
    const html = view({ tasks: [T("a", { due: at(17, 17) })], onFocus: noop }, "en");
    expect(html).toContain("Mark done: a");
    expect(html).toContain("Start focus for: a");
    expect(html).toContain(">Today<");
  });
});

describe("TasksSettings", () => {
  const render = (settings = DEFAULT_TASKS_SETTINGS, viLang = true) => renderToStaticMarkup(h(TasksSettings, { vi: viLang, settings, onSettings: noop }));
  it("mặc định: bật tính năng, Google/Microsoft TẮT; công tắc có role=switch và nhãn", () => {
    const html = render();
    const sw = [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].map((m) => m[0]);
    expect(sw).toHaveLength(4);
    expect(sw.find((s) => s.includes('aria-label="Google Tasks"'))).toContain('aria-checked="false"');
    expect(sw.find((s) => s.includes('aria-label="Microsoft To Do"'))).toContain('aria-checked="false"');
    expect(sw.find((s) => s.includes('aria-label="Bật Việc cần làm"'))).toContain('aria-checked="true"');
  });
  it("tắt tính năng → các công tắc con bị khóa", () => {
    const html = render({ ...DEFAULT_TASKS_SETTINGS, enabled: false });
    const g = [...html.matchAll(/<button[^>]*aria-label="Google Tasks"[^>]*>/g)][0]![0];
    expect(g).toContain("disabled");
  });
  it("giải thích quyền cần thiết và việc gọi mạng chỉ khi bật nguồn; tiếng Anh", () => {
    const vn = text(render());
    expect(vn).toContain("tasks.readonly");
    expect(vn).toContain("Tasks.ReadWrite");
    expect(vn).toContain("Mặc định tắt");
    expect(text(render(DEFAULT_TASKS_SETTINGS, false))).toContain("Required permissions");
  });
});

describe("api (cầu IPC)", () => {
  it("parseList bỏ phần tử hỏng, từ chối không-phải-mảng", () => {
    expect(parseList([T("a"), { id: 1 }, null])).toEqual([T("a")]);
    expect(() => parseList({})).toThrow();
  });
  it("parseReply", () => {
    expect(parseReply({ ok: true, task: T("a") })).toEqual({ ok: true, task: T("a") });
    expect(parseReply({ ok: false, error: "full" })).toEqual({ ok: false, error: "full" });
    expect(() => parseReply({ ok: true, task: {} })).toThrow();
    expect(() => parseReply(null)).toThrow();
  });
  it("parseSources bỏ nguồn/trạng thái lạ, cắt detail", () => {
    const r = parseSources([{ source: "google", enabled: true, state: "ok", syncing: false, count: 2, detail: "x".repeat(100) }, { source: "evil", state: "ok" }, { source: "microsoft", state: "weird" }]);
    expect(r).toHaveLength(1);
    expect(r[0]!.detail).toHaveLength(40);
  });
  it("createTaskApi gọi đúng kênh + tham số, và nghe 'changed'", async () => {
    const invoke = vi.fn(async (name: string) => (name === "list" ? [T("a")] : name === "remove" ? { ok: true } : name === "sources" || name === "sync" ? [] : { ok: true, task: T("a") }));
    let handler: ((d: unknown) => void) | null = null;
    const api = createTaskApi(() => ({ invoke, on: (e, cb) => { expect(e).toBe("changed"); handler = cb; return () => { handler = null; }; } }));
    expect(await api.list()).toEqual([T("a")]);
    await api.add({ title: "x", quick: true });
    await api.toggle("a", true);
    await api.edit("a", { title: "y" });
    expect(await api.remove("a")).toBe(true);
    await api.link("a", { kind: "focus", id: "S" });
    await api.sources();
    await api.sync("google");
    expect(invoke.mock.calls.map((c) => c.slice(0, 3))).toEqual([["list"], ["add", { title: "x", quick: true }], ["toggle", "a", true], ["edit", "a", { title: "y" }], ["remove", "a"], ["link", "a", { kind: "focus", id: "S" }], ["sources"], ["sync", "google"]]);
    const cb = vi.fn();
    const off = api.onChanged(cb);
    handler!({});
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    expect(handler).toBeNull();
  });
  it("thiếu cầu: mọi lời gọi reject, onChanged không ném", async () => {
    const api = createTaskApi(() => null);
    await expect(api.list()).rejects.toThrow("task bridge missing");
    await expect(api.add("x")).rejects.toThrow();
    expect(() => api.onChanged(() => {})()).not.toThrow();
  });
});

describe("tasks.css", () => {
  const css = readFileSync("src/renderer/styles/tasks.css", "utf8");
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  it("mọi lớp đều có tiền tố tsk-", () => {
    for (const m of code.matchAll(/\.([a-zA-Z][\w-]*)/g)) expect(m[1], m[0]).toMatch(/^(tsk-|tsk$|is-)/);
  });
  it("không viết cứng màu hay px; chỉ animate opacity/transform", () => {
    expect(code).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
    expect(code).not.toMatch(/\d\s*px\b/);
    for (const m of code.matchAll(/transition:\s*([^;]+);/g)) expect(m[1]).toMatch(/^(none|opacity|transform)\b/);
    for (const m of code.matchAll(/(?:^|[^-])color:\s*([^;]+);/g)) expect(m[1], m[0]).toMatch(/^(var\(--ai-|Highlight|GrayText|inherit|transparent)/);
  });
});
