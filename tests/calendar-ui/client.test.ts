// Client IPC có kiểu của lịch M3: chuẩn hóa giá trị rỗng/sai dạng khi module tắt, truyền đúng tên kênh và thứ tự đối số.
import { describe, expect, it } from "vitest";
import { createCalendarClient, type Invoke } from "../../src/renderer/calendar/client";

function fake(replies: Record<string, unknown> = {}, root: Record<string, unknown> = {}) {
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const invoke: Invoke = async (name, ...args) => {
    calls.push({ name, args });
    const r = replies[name];
    if (r instanceof Error) throw r;
    return r;
  };
  return { calls, client: createCalendarClient(invoke, async (ch, ...a) => { calls.push({ name: ch, args: a }); return ch in root ? root[ch] : true; }) };
}

describe("calendar client", () => {
  it("gọi đúng tên kênh và thứ tự đối số", async () => {
    const { client, calls } = fake({ snooze: true, notMeeting: true, completeTask: true, toggleCalendar: true, disconnect: true });
    await client.snooze("k1", 5);
    await client.snooze("k1", "free");
    await client.notMeeting("k1");
    await client.completeTask("acc", "t1");
    await client.toggleCalendar("acc", "cal", false);
    await client.disconnect("acc");
    expect(calls.map((c) => [c.name, ...c.args])).toEqual([
      ["snooze", "k1", 5], ["snooze", "k1", "free"], ["notMeeting", "k1"], ["completeTask", "acc", "t1"], ["toggleCalendar", "acc", "cal", false], ["disconnect", "acc"],
    ]);
  });

  it("module tắt trả rỗng/undefined: mảng thành [], boolean thành false, prepare/tzChange thành null", async () => {
    const { client } = fake({});
    expect(await client.today()).toEqual([]);
    expect(await client.missed()).toEqual([]);
    expect(await client.conflicts()).toEqual([]);
    expect(await client.accounts()).toEqual([]);
    expect(await client.tasks()).toEqual([]);
    expect(await client.snooze("k", 1)).toBe(false);
    expect(await client.dismissMissed("k")).toBe(false);
    expect(await client.prepare("k")).toBeNull();
    expect(await client.tzChange()).toBeNull();
    expect(await client.state()).toBeNull();
  });

  it("chỉ true thật mới là thành công (chuỗi 'true', 1 đều là false)", async () => {
    const { client } = fake({ join: "true", dismiss: 1, dismissTz: true });
    expect(await client.join("k")).toBe(false);
    expect(await client.dismiss("k")).toBe(false);
    expect(await client.dismissTz()).toBe(true);
  });

  it("lọc phần tử sai dạng khỏi danh sách", async () => {
    const { client } = fake({
      missed: [{ key: "a", title: "X", start: 1, end: 2, minutesAgo: 3, ongoing: false, joinable: false }, null, 5, { title: "thiếu khóa" }],
      today: [{ type: "event", key: "e", at: 1, end: 2, title: "T", allDay: false, color: "#fff", join: false, conflict: false, tentative: false, response: "none" }, { type: "lạ" }, "x"],
    });
    expect((await client.missed()).map((m) => m.key)).toEqual(["a"]);
    expect((await client.today()).length).toBe(1);
  });

  it("lỗi IPC (reject) được giữ nguyên để giao diện phân biệt lỗi với rỗng", async () => {
    const { client } = fake({ today: new Error("boom"), state: new Error("off") });
    await expect(client.today()).rejects.toThrow("boom");
    await expect(client.state()).rejects.toThrow("off");
  });

  it("connect: kết quả sai dạng thành { ok: false }, đúng dạng được giữ", async () => {
    expect(await fake({}).client.connect("google")).toEqual({ ok: false, error: "unavailable" });
    expect(await fake({ connect: { ok: true, accountId: "a1" } }).client.connect("graph", { clientId: "x" })).toEqual({ ok: true, accountId: "a1" });
    expect(await fake({ connect: { ok: false, error: "cancelled" } }).client.connect("google")).toEqual({ ok: false, error: "cancelled" });
  });

  it("connect truyền nhà cung cấp và tùy chọn nguyên vẹn", async () => {
    const { client, calls } = fake({ connect: { ok: true, accountId: "z" } });
    await client.connect("caldav", { serverUrl: "https://dav.example.com", username: "u", password: "p" });
    expect(calls[0]).toEqual({ name: "connect", args: ["caldav", { serverUrl: "https://dav.example.com", username: "u", password: "p" }] });
  });

  it("openLink chỉ nhận https và không gọi main với scheme khác", async () => {
    const { client, calls } = fake({});
    expect(await client.openLink("javascript:alert(1)")).toBe(false);
    expect(await client.openLink("file:///C:/x")).toBe(false);
    expect(await client.openLink("http://example.com")).toBe(false);
    expect(calls.length).toBe(0);
    expect(await client.openLink("https://docs.example.com/d/1")).toBe(true);
    expect(calls[0]).toEqual({ name: "open:link", args: ["https://docs.example.com/d/1"] });
  });

  it("saveNote gọi kênh notes:save có sẵn và chỉ true khi main báo ok", async () => {
    const a = fake({}, { "notes:save": { ok: true, file: "x.md" } });
    expect(await a.client.saveNote("# Họp\n\nnội dung")).toBe(true);
    expect(a.calls[0]).toEqual({ name: "notes:save", args: ["# Họp\n\nnội dung"] });
    expect(await fake({}, { "notes:save": { ok: false } }).client.saveNote("x")).toBe(false);
    expect(await fake({}, { "notes:save": undefined }).client.saveNote("x")).toBe(false);
  });
});
