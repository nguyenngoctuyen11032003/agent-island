import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { iconKeyOf } from "../../src/core/app-identity";

/** Icon app trên thông báo: không chạy PowerShell thật (ps.ts giả), dòng JSON được bơm tay. */
const procs: Array<EventEmitter & { say(o: unknown): void }> = [];
const runs: string[][] = [];
vi.mock("../../src/main/modules/ps", () => ({
  writeScript: () => "x.ps1",
  runPs: async (_s: string, args: string[]) => { runs.push(args); return ""; },
  spawnPs: (_s: string, onLine: (l: string) => void) => {
    const p = Object.assign(new EventEmitter(), {
      exitCode: null, stdin: { destroyed: false, write: () => true }, kill: () => {},
      say: (o: unknown) => onLine(JSON.stringify(o)),
    });
    procs.push(p);
    return p;
  },
}));

/** Không đọc cơ sở dữ liệu thông báo thật của máy chạy test. */
const reads: number[] = [];
vi.mock("../../src/main/win-sender-db", () => ({ winSenderDb: { read: (id: number) => { reads.push(id); return undefined; }, icon: () => undefined } }));

import { bindHost, mainModule, NotificationCenter, notifList } from "../../src/main/modules/notifications";
import type { ModuleContext, ModuleHost } from "../../src/main/modules/host";
import { loadSettings } from "../../src/main/settings";

afterEach(() => { mainModule?.stop(); procs.length = 0; runs.length = 0; reads.length = 0; });

type Summary = { icon: string; text: string; sub?: string; source?: string; iconKey?: string };

function setup(over: { privacyMode?: boolean } = {}) {
  bindHost({ dndRequested: () => false, dndOwners: () => [], onDndChange: () => () => {}, fail: () => {}, onChange: () => {} } as unknown as ModuleHost);
  const base = loadSettings();
  const settings = { ...base, dndUntil: 0, language: "vi" as const, privacyMode: false, ...over, features: { ...base.features, notifications: { ...(base.features as Record<string, object>).notifications, mirrorWindows: true } } };
  const latest: Summary[] = [];
  const ctx = { settings: () => settings, emit: (a: { key: string; summary: Summary }) => { if (a.key === "latest") latest.push(a.summary); }, remove: () => {}, setData: () => {}, log: () => {}, chime: () => {} } as unknown as ModuleContext;
  void mainModule!.start(ctx);
  let id = 0;
  const toast = (o: { app?: string; aumid?: string; title?: string; body?: string }) => procs[0]!.say({ add: { id: ++id, app: "UniKeyNT", aumid: "longpk.unikey.win8", title: "Người gửi", body: "dòng một\ndòng hai", at: 1, ...o } });
  return { latest, toast };
}

describe("NotificationCenter: iconKey thay cho AUMID", () => {
  it("list() có iconKey, không bao giờ có AUMID; không AUMID thì không có iconKey", () => {
    const c = new NotificationCenter();
    c.add({ source: "windows", app: "A", title: "t", body: "b", at: 1, aumid: "X!App" });
    c.add({ source: "windows", app: "", title: "t2", body: "", at: 2 });
    const [noId, withId] = c.list();
    expect(withId!.iconKey).toBe(iconKeyOf("X!App"));
    expect(JSON.stringify(c.list())).not.toContain("X!App");
    expect(noId).not.toHaveProperty("iconKey");
  });
});

describe.skipIf(process.platform !== "win32")("thẻ thông báo Windows chép lại", () => {
  it("người gửi là tiêu đề, xem trước là dòng đầu nội dung, tên app đi riêng, kèm iconKey", () => {
    const x = setup();
    x.toast({});
    expect(x.latest[0]).toMatchObject({ icon: "bell", text: "Người gửi", sub: "dòng một", source: "UniKeyNT", iconKey: iconKeyOf("longpk.unikey.win8") });
    expect(JSON.stringify(x.latest[0])).not.toContain("longpk");
    expect(notifList()[0]!.iconKey).toBe(iconKeyOf("longpk.unikey.win8"));
  });

  it("không có AppInfo: giữ biểu tượng cũ, không có nhãn app, không có dòng phụ bắt đầu bằng ' · '", () => {
    const x = setup();
    x.toast({ app: "", aumid: "" });
    x.toast({ app: "", aumid: "", body: "" });
    expect(reads).toEqual([1, 2]); // bản ghi được tra ở bộ đọc giả
    expect(x.latest[0]!.sub).toBe("dòng một");
    expect(x.latest[0]).not.toHaveProperty("source");
    expect(x.latest[0]).not.toHaveProperty("iconKey");
    expect(x.latest[1]!.sub).toBeUndefined();
  });

  it("tiêu đề trùng tên app: không lặp tên; không nội dung: không có dòng phụ", () => {
    const x = setup();
    x.toast({ title: "UniKeyNT", body: "" });
    expect(x.latest[0]!.text).toBe("UniKeyNT");
    expect(x.latest[0]!.sub).toBeUndefined();
    expect(x.latest[0]).not.toHaveProperty("source");
  });

  it("ẩn nội dung (riêng tư): chỉ tên app + icon, không người gửi, không chữ", () => {
    const x = setup({ privacyMode: true });
    x.toast({});
    expect(x.latest[0]).toMatchObject({ text: "UniKeyNT", iconKey: iconKeyOf("longpk.unikey.win8") });
    expect(x.latest[0]!.sub).toBeUndefined();
    expect(x.latest[0]).not.toHaveProperty("source");
    expect(JSON.stringify(x.latest[0])).not.toMatch(/Người gửi|dòng/);
  });
});
