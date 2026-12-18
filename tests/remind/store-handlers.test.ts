import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { realFs, type PermFs } from "../../src/main/permrules/fs";
import { createRmdHandlers } from "../../src/main/remind/handlers";
import { createProcessLister, parseTasklistCsv } from "../../src/main/remind/process-list";
import { createReminderStore, isPending, sanitize } from "../../src/main/remind/store";
import { MIN, T0, Z, at, makeRig, type Rig } from "./rig";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "rmd-st-")); dirs.push(d); return d; };
const rigs: Rig[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true }); while (rigs.length) rigs.pop()?.cleanup(); });

describe("kho reminders.json", () => {
  it("ghi nguyên tử và đọc lại; không để lại file .tmp", () => {
    const file = join(tmp(), "sub", "reminders.json");
    const s = createReminderStore({ file, now: () => T0 });
    expect(s.add({ id: "a", text: "x", trigger: { kind: "time", at: T0 + MIN }, createdAt: T0 })).toBe(true);
    expect(s.add({ id: "b", text: "y", trigger: { kind: "app", app: "Code" }, createdAt: T0 })).toBe(true);
    expect(s.add({ id: "a", text: "trùng", trigger: { kind: "time", at: T0 + 2 * MIN }, createdAt: T0 })).toBe(false);
    // M11: safe-fs thêm reminders.json.bak (bản trước); điều cần chứng minh là KHÔNG còn file .tmp.
    expect(readdirSync(join(file, "..")).filter((n) => n !== "reminders.json.bak")).toEqual(["reminders.json"]);
    const again = createReminderStore({ file, now: () => T0 });
    expect(again.list().map((r) => r.id)).toEqual(["a", "b"]);
    expect(again.get("b")?.trigger).toEqual({ kind: "app", app: "code.exe" });
    expect(JSON.parse(readFileSync(file, "utf8")).v).toBe(1);
  });

  it("file hỏng → đổi tên .corrupt-<ms> và bắt đầu rỗng", () => {
    const d = tmp();
    const file = join(d, "reminders.json");
    writeFileSync(file, "{ không phải json");
    const s = createReminderStore({ file, now: () => 1234 });
    expect(s.list()).toEqual([]);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(`${file}.corrupt-1234`)).toBe(true);
    expect(s.add({ id: "a", text: "x", trigger: { kind: "time", at: 5 }, createdAt: 1 })).toBe(true);
    expect(existsSync(file)).toBe(true);
  });

  it("JSON đúng nhưng sai hình dạng (không phải mảng items) cũng được coi là hỏng; phần tử xấu bị bỏ", () => {
    const d = tmp();
    const f1 = join(d, "a.json");
    writeFileSync(f1, JSON.stringify({ hello: 1 }));
    expect(createReminderStore({ file: f1, now: () => 7 }).list()).toEqual([]);
    expect(existsSync(`${f1}.corrupt-7`)).toBe(true);
    const f2 = join(d, "b.json");
    writeFileSync(f2, JSON.stringify({ v: 1, items: [
      { id: "ok", text: " tốt ", trigger: { kind: "time", at: 9 }, createdAt: 1, repeat: "daily", snoozeUntil: 20 },
      { id: "ok", text: "trùng id", trigger: { kind: "time", at: 9 }, createdAt: 1 },
      { id: "", text: "x", trigger: { kind: "time", at: 9 }, createdAt: 1 },
      { id: "no-text", text: "", trigger: { kind: "time", at: 9 }, createdAt: 1 },
      { id: "bad-at", text: "x", trigger: { kind: "time", at: "mai" }, createdAt: 1 },
      { id: "bad-app", text: "x", trigger: { kind: "app", app: "a<b" }, createdAt: 1 },
      { id: "app-repeat", text: "x", trigger: { kind: "app", app: "code" }, createdAt: 1, repeat: "daily" },
      5, null, "x",
    ] }));
    const s = createReminderStore({ file: f2, now: () => 7 });
    expect(s.list().map((r) => r.id)).toEqual(["ok", "app-repeat"]);
    expect(s.get("ok")).toMatchObject({ text: "tốt", repeat: "daily", snoozeUntil: 20 });
    expect(s.get("app-repeat")?.repeat).toBeUndefined();
    expect(existsSync(`${f2}.corrupt-7`)).toBe(false);
  });

  it("chấp nhận BOM và dạng mảng trần", () => {
    const f = join(tmp(), "r.json");
    writeFileSync(f, "\ufeff" + JSON.stringify([{ id: "a", text: "x", trigger: { kind: "time", at: 3 }, createdAt: 1 }]));
    expect(createReminderStore({ file: f, now: () => 1 }).list()).toHaveLength(1);
  });

  it("lỗi ghi không ném: bộ nhớ vẫn đúng, lastError báo lỗi, ghi lại được khi hết lỗi", () => {
    const d = tmp();
    let failing = true;
    const fs: PermFs = { ...realFs, writeFileSync: (p, data) => { if (failing) throw new Error("đĩa đầy"); realFs.writeFileSync(p, data); } };
    const s = createReminderStore({ file: join(d, "r.json"), now: () => 1, fs });
    expect(s.add({ id: "a", text: "x", trigger: { kind: "time", at: 3 }, createdAt: 1 })).toBe(true);
    expect(s.lastError()).toContain("đĩa đầy");
    expect(s.list()).toHaveLength(1);
    failing = false;
    s.add({ id: "b", text: "y", trigger: { kind: "time", at: 4 }, createdAt: 1 });
    expect(s.lastError()).toBeNull();
    expect(createReminderStore({ file: join(d, "r.json"), now: () => 1 }).list()).toHaveLength(2);
  });

  it("update / remove / list trả bản sao", () => {
    const s = createReminderStore({ file: join(tmp(), "r.json"), now: () => 1 });
    s.add({ id: "a", text: "x", trigger: { kind: "time", at: 3 }, createdAt: 1 });
    const l = s.list(); l[0]!.text = "bị sửa ngoài"; expect(s.get("a")?.text).toBe("x");
    expect(s.update("a", (r) => { r.text = "mới"; })?.text).toBe("mới");
    expect(s.update("a", (r) => { r.text = ""; })).toBeUndefined(); // sai hình dạng: không áp dụng
    expect(s.get("a")?.text).toBe("mới");
    expect(s.update("zz", () => {})).toBeUndefined();
    expect(s.remove("a")).toBe(true);
    expect(s.remove("a")).toBe(false);
  });

  it("prune: bỏ nhắc đã bắn quá 30 ngày và quá 50 mục; giữ nhắc đang chờ", () => {
    let t = T0;
    const s = createReminderStore({ file: join(tmp(), "r.json"), now: () => t });
    s.add({ id: "old", text: "x", trigger: { kind: "time", at: 1 }, createdAt: 1, firedAt: T0 - 31 * 86_400_000 });
    s.add({ id: "wait", text: "x", trigger: { kind: "time", at: T0 + 1 }, createdAt: 1 });
    s.add({ id: "rep", text: "x", trigger: { kind: "time", at: T0 + 1 }, createdAt: 1, repeat: "daily", firedAt: T0 - 40 * 86_400_000 });
    for (let i = 0; i < 55; i++) s.add({ id: `f${i}`, text: "x", trigger: { kind: "time", at: 1 }, createdAt: 1, firedAt: T0 - i * 1000 });
    expect(s.prune()).toBe(1 + 5);
    const ids = s.list().map((r) => r.id);
    expect(ids).toContain("wait"); expect(ids).toContain("rep"); expect(ids).not.toContain("old");
    expect(ids).toContain("f0"); expect(ids).not.toContain("f54");
    t += 1;
  });

  it("isPending", () => {
    expect(isPending({ id: "a", text: "x", trigger: { kind: "time", at: 1 }, createdAt: 1 })).toBe(true);
    expect(isPending({ id: "a", text: "x", trigger: { kind: "time", at: 1 }, createdAt: 1, firedAt: 2 })).toBe(false);
    expect(isPending({ id: "a", text: "x", trigger: { kind: "time", at: 1 }, createdAt: 1, firedAt: 2, repeat: "weekdays" })).toBe(true);
    expect(sanitize(undefined)).toBeUndefined();
  });
});

describe("danh sách tiến trình", () => {
  it("parseTasklistCsv", () => {
    const out = '"System Idle Process","0","Services","0","8 K"\r\n"Code.exe","123","Console","1","100,000 K"\r\n"Code.exe","124","Console","1","1 K"\r\nrác\r\n\r\n"a,b.exe","1"';
    expect(parseTasklistCsv(out)).toEqual(["System Idle Process", "Code.exe", "a,b.exe"]);
    expect(parseTasklistCsv(undefined as never)).toEqual([]);
  });
  it("createProcessLister: gọi đúng tasklist cố định; không phải Windows thì rỗng, không chạy gì", async () => {
    const calls: Array<[string, readonly string[]]> = [];
    const run = async (cmd: string, args: readonly string[]) => { calls.push([cmd, args]); return '"x.exe","1"'; };
    expect(await createProcessLister({ run, platform: "win32" })()).toEqual(["x.exe"]);
    expect(calls).toEqual([["tasklist.exe", ["/FO", "CSV", "/NH"]]]);
    expect(await createProcessLister({ run, platform: "linux" })()).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe("kênh rmd:* (handlers, tham số unknown)", () => {
  function h() {
    const r = makeRig(); rigs.push(r);
    return { r, h: createRmdHandlers({ service: r.svc, now: () => r.clock.now(), zone: Z }) };
  }

  it("parse: xem trước, không lưu", () => {
    const { r, h: x } = h();
    const p = x.parse("nhắc tôi 3 giờ chiều gọi khách");
    expect(p.ok).toBe(true);
    expect(r.svc.list().pending).toHaveLength(0);
    expect(x.parse(123).ok).toBe(false);
    expect(x.parse("a".repeat(5000)).ok).toBe(false);
    expect(x.parse("remind me when I get home")).toMatchObject({ ok: false, code: "location" });
  });

  it("add bằng câu tự nhiên: lưu khi chắc chắn", () => {
    const { r, h: x } = h();
    const res = x.add("nhắc tôi 3 giờ chiều gọi khách");
    expect(res.ok).toBe(true);
    if (res.ok) { expect(res.reminder.text).toBe("gọi khách"); expect(res.reminder.trigger).toEqual({ kind: "time", at: at(2026, 12, 17, 15) }); expect(res.parsed?.confidence).toBe("high"); }
    expect(r.svc.list().pending).toHaveLength(1);
  });

  it("add: câu không chắc cần xác nhận; xác nhận rồi mới lưu", () => {
    const { r, h: x } = h();
    const a = x.add("nhắc tôi 7h họp");
    expect(a).toMatchObject({ ok: false, code: "needs-confirm" });
    if (!a.ok) { expect(a.parsed?.confidence).toBe("medium"); expect(a.message.vi).toMatch(/sáng hay chiều/); }
    expect(r.svc.list().pending).toHaveLength(0);
    const b = x.add("nhắc tôi 7h họp", { confirm: true });
    expect(b.ok).toBe(true);
    expect(x.add("nhắc tôi 7h họp", { confirm: "true" }).ok).toBe(false);
    expect(r.svc.list().pending).toHaveLength(1);
  });

  it("add: câu theo vị trí / không có điều kiện bị từ chối với mã rõ ràng", () => {
    const { x } = { x: h().h };
    expect(x.add("nhắc tôi khi tôi đến công ty")).toMatchObject({ ok: false, code: "location" });
    expect(x.add("mua sữa")).toMatchObject({ ok: false, code: "no-trigger" });
    expect(x.add("")).toMatchObject({ ok: false, code: "empty" });
    expect(x.add("a".repeat(5000))).toMatchObject({ ok: false, code: "too-long" });
  });

  it("add bằng đối tượng: kiểm chặt kiểu", () => {
    const { r, h: x } = h();
    const t = r.clock.now() + 10 * MIN;
    expect(x.add({ text: "đối tượng", trigger: { kind: "time", at: t }, repeat: "daily" })).toMatchObject({ ok: true });
    expect(x.add({ text: "app", trigger: { kind: "app", app: "Chrome" } })).toMatchObject({ ok: true, reminder: { trigger: { kind: "app", app: "chrome.exe" } } });
    const bads: unknown[] = [
      null, undefined, 5, true, [], {}, { text: 1, trigger: { kind: "time", at: t } }, { text: "x" }, { text: "x", trigger: null },
      { text: "x", trigger: { kind: "time", at: "1" } }, { text: "x", trigger: { kind: "time", at: Infinity } }, { text: "x", trigger: { kind: "app", app: 5 } },
      { text: "x", trigger: { kind: "geo", lat: 1, lng: 2 } }, { text: "x", trigger: { kind: "app", app: "a".repeat(300) } },
    ];
    for (const b of bads) expect(x.add(b), JSON.stringify(b)).toMatchObject({ ok: false });
    expect(x.add({ text: "x", trigger: { kind: "time", at: r.clock.now() - 5 } })).toMatchObject({ ok: false, code: "past" });
    expect(r.svc.list().pending).toHaveLength(2);
  });

  it("cancel và snooze kiểm id và số phút", () => {
    const { r, h: x } = h();
    const res = x.add({ text: "x", trigger: { kind: "time", at: r.clock.now() + 60 * MIN } });
    if (!res.ok) throw new Error();
    const id = res.reminder.id;
    for (const bad of [undefined, null, 5, "", "a b", "a".repeat(81), "../x", {}]) {
      expect(x.cancel(bad)).toEqual({ ok: false });
      expect(x.snooze(bad, 5)).toEqual({ ok: false });
    }
    expect(x.snooze(id, "5")).toMatchObject({ ok: true }); // sai kiểu → mặc định 10 phút
    expect(r.svc.list().pending[0]?.trigger).toEqual({ kind: "time", at: r.clock.now() + 10 * MIN });
    expect(x.snooze(id, 30)).toMatchObject({ ok: true, reminder: { id } });
    expect(x.snooze("khong-co")).toEqual({ ok: false });
    expect(x.cancel(id)).toEqual({ ok: true });
    expect(x.cancel(id)).toEqual({ ok: false });
  });

  it("list trả cả cờ bật/tắt", () => {
    const { r, h: x } = h();
    expect(x.list()).toMatchObject({ pending: [], fired: [], enabled: true, appsEnabled: true });
    r.settings.apps = false;
    expect(x.list().appsEnabled).toBe(false);
  });
});
