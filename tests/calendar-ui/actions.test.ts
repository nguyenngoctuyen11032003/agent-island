import { describe, expect, it } from "vitest";
import { createActions } from "../../src/renderer/calendar/actions";
import { createCalendarClient, type Invoke } from "../../src/renderer/calendar/client";

function setup(replies: Record<string, unknown>, root: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const toasts: string[] = [];
  let reloads = 0;
  const invoke: Invoke = async (name, ...args) => {
    calls.push([name, ...args.map((a) => JSON.stringify(a))].join(" "));
    const r = replies[name];
    if (r instanceof Error) throw r;
    return r;
  };
  const client = createCalendarClient(invoke, async (ch, ...a) => { calls.push([ch, ...a.map(String)].join(" ")); return ch in root ? root[ch] : true; });
  const act = createActions(client, { toast: (k) => toasts.push(k), reload: () => { reloads++; } });
  return { act, calls, toasts, reloads: () => reloads };
}

describe("hành động của giao diện lịch", () => {
  it("join: thành công không báo gì; thất bại (false hoặc ném lỗi) báo joinFailed", async () => {
    const a = setup({ join: true });
    expect(await a.act.join("k")).toBe(true);
    expect(a.toasts).toEqual([]);
    const b = setup({ join: false });
    expect(await b.act.join("k")).toBe(false);
    const c = setup({ join: new Error("x") });
    expect(await c.act.join("k")).toBe(false);
    expect(b.toasts).toEqual(["joinFailed"]);
    expect(c.toasts).toEqual(["joinFailed"]);
  });
  it("snooze 5 phút gọi snooze(key, 5), báo đã hoãn và tải lại", async () => {
    const a = setup({ snooze: true });
    expect(await a.act.snooze("k", 5)).toBe(true);
    expect(a.calls[0]).toBe('snooze "k" 5');
    expect(a.toasts).toEqual(["snoozed"]);
    expect(a.reloads()).toBe(1);
  });
  it("snooze 'khi tôi rảnh' gửi chuỗi free; lỗi thì báo actionFailed và không tải lại", async () => {
    const a = setup({ snooze: false });
    expect(await a.act.snooze("k", "free")).toBe(false);
    expect(a.calls[0]).toBe('snooze "k" "free"');
    expect(a.toasts).toEqual(["actionFailed"]);
    expect(a.reloads()).toBe(0);
  });
  it("notMeeting: báo đã ghi nhớ khi thành công", async () => {
    const a = setup({ notMeeting: true });
    expect(await a.act.notMeeting("k")).toBe(true);
    expect(a.toasts).toEqual(["notMeetingDone"]);
    const b = setup({ notMeeting: new Error("off") });
    expect(await b.act.notMeeting("k")).toBe(false);
    expect(b.toasts).toEqual(["actionFailed"]);
  });
  it("dismissMissed / dismissTz / dismiss: im lặng khi thành công, tải lại; báo lỗi khi thất bại", async () => {
    const a = setup({ dismissMissed: true, dismissTz: true, dismiss: true });
    await a.act.dismissMissed("m"); await a.act.dismissTz(); await a.act.dismiss("k");
    expect(a.toasts).toEqual([]);
    expect(a.reloads()).toBe(3);
    const b = setup({ dismissMissed: false });
    await b.act.dismissMissed("m");
    expect(b.toasts).toEqual(["actionFailed"]);
  });
  it("completeTask báo taskFailed khi lỗi để giao diện hoàn tác dấu tích", async () => {
    const a = setup({ completeTask: true });
    expect(await a.act.completeTask("acc", "t")).toBe(true);
    const b = setup({ completeTask: false });
    expect(await b.act.completeTask("acc", "t")).toBe(false);
    expect(b.toasts).toEqual(["taskFailed"]);
  });
  it("openLink: link không https bị chặn ngay ở renderer và báo linkFailed; https đi qua open:link", async () => {
    const a = setup({});
    expect(await a.act.openLink("javascript:alert(1)")).toBe(false);
    expect(a.toasts).toEqual(["linkFailed"]);
    expect(a.calls.length).toBe(0);
    expect(await a.act.openLink("https://docs.example.com/x")).toBe(true);
    expect(a.calls).toEqual(["open:link https://docs.example.com/x"]);
  });
  it("saveMeetingNote tạo ghi chú có tiêu đề + giờ họp + nội dung người dùng gõ; nội dung rỗng thì không lưu", async () => {
    const a = setup({}, { "notes:save": { ok: true } });
    expect(await a.act.saveMeetingNote("Sprint planning", "09:00 – 09:30", "  chốt ngày release ")).toBe(true);
    expect(a.calls[0]).toContain("# Sprint planning");
    expect(a.calls[0]).toContain("09:00 – 09:30");
    expect(a.calls[0]).toContain("chốt ngày release");
    expect(a.toasts).toEqual(["noteSaved"]);
    const b = setup({}, { "notes:save": { ok: true } });
    expect(await b.act.saveMeetingNote("X", "t", "   ")).toBe(false);
    expect(b.calls.length).toBe(0);
  });
  it("createTask dùng kênh addTask; main từ chối (Việc cần làm đang tắt) thì báo taskUnsupported", async () => {
    const a = setup({ addTask: true });
    expect(await a.act.createTask("Gửi biên bản họp Sprint")).toBe(true);
    expect(a.toasts).toEqual(["taskCreated"]);
    const b = setup({ addTask: new Error("No handler registered for 'calendar:addTask'") });
    expect(await b.act.createTask("x")).toBe(false);
    expect(b.toasts).toEqual(["taskUnsupported"]);
  });
  it("connect thành công tải lại danh sách tài khoản; thất bại trả mã lỗi để hiển thị tại chỗ", async () => {
    const a = setup({ connect: { ok: true, accountId: "z" } });
    expect(await a.act.connect("google", { clientId: "i", clientSecret: "s" })).toEqual({ ok: true, accountId: "z" });
    expect(a.reloads()).toBe(1);
    const b = setup({ connect: { ok: false, error: "cancelled" } });
    expect(await b.act.connect("graph", { clientId: "i" })).toEqual({ ok: false, error: "cancelled" });
    const c = setup({ connect: new Error("boom") });
    expect(await c.act.connect("graph", { clientId: "i" })).toEqual({ ok: false, error: "unavailable" });
  });
});
