import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PRIV_CHANNELS } from "../../src/core/m10-types";
import { DEFAULTS } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { parseExportArg, parseWipeArg, registerPrivChannels, type PrivDeps } from "../../src/main/priv/ipc";
import { listAll, sandbox, seed, type Sandbox } from "./helpers";

let sb: Sandbox;
let logs: string[];
let handlers: Map<string, (...a: unknown[]) => unknown>;
let picks: Array<string | null>;
let after = 0;
let runtimeThrows = false;

const settings = () => ({ modules: { ...DEFAULTS.modules }, assistantProvider: "cli", features: loadFeatures(undefined) as Record<string, unknown>, notesDir: "" });
const mk = (over: Partial<PrivDeps> = {}): PrivDeps => ({
  env: sb.env, now: () => Date.UTC(2026, 5, 1), appVersion: () => "1.0.0", settings,
  settingsExport: () => ({ version: 1, data: {} }), runtime: () => { if (runtimeThrows) throw new Error("lịch chưa sẵn sàng"); return { icalHosts: ["cal.example.org"], calendarAccounts: [] }; },
  chooseDir: async () => picks.shift() ?? null, log: (m) => logs.push(m), afterWipe: () => { after++; }, ...over,
});
const install = (over: Partial<PrivDeps> = {}) => { handlers = new Map(); registerPrivChannels({ handle: (ch, fn) => { handlers.set(ch, fn as never); } }, mk(over)); };
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a) as Promise<any> | any;

beforeEach(() => { sb = sandbox(); seed(sb.dataDir); logs = []; picks = []; after = 0; runtimeThrows = false; install(); });
afterEach(() => sb.cleanup());

describe("kênh priv:*", () => {
  it("đăng ký đúng 5 kênh của hợp đồng", () => {
    expect([...handlers.keys()].sort()).toEqual(PRIV_CHANNELS.map((c) => `priv:${c}`).sort());
  });

  it("parseExportArg/parseWipeArg kiểm chặt kiểu", () => {
    expect(parseExportArg(undefined)).toEqual({});
    expect(parseExportArg(null)).toEqual({});
    expect(parseExportArg({})).toEqual({});
    expect(parseExportArg({ dir: "" })).toEqual({});
    expect(parseExportArg({ dir: "C:\\x" })).toEqual({ dir: "C:\\x" });
    for (const bad of [5, "dir", [], [{ dir: "x" }], { dir: 5 }, { dir: {} }, { dir: "a\u0000b" }, { dir: "x".repeat(1001) }, true]) expect(parseExportArg(bad), JSON.stringify(bad)).toBeNull();
    expect(parseWipeArg({ confirm: true })).toEqual({ confirm: true });
    expect(parseWipeArg({ confirm: true, dir: "/" })).toEqual({ confirm: true });
    for (const bad of [undefined, null, true, "true", {}, { confirm: "true" }, { confirm: 1 }, { confirm: false }, [{ confirm: true }], { Confirm: true }]) expect(parseWipeArg(bad), JSON.stringify(bad)).toBeNull();
  });

  it("connections: dựng từ cài đặt + tên máy chủ lịch; lỗi dịch vụ lịch không làm hỏng danh sách", async () => {
    const l = call("priv:connections") as Array<{ label: string; hosts: string[] }>;
    expect(l.length).toBeGreaterThan(15);
    expect(l.find((c) => c.label === "conn_cal_ical")!.hosts).toEqual(["cal.example.org"]);
    runtimeThrows = true;
    const l2 = call("priv:connections") as Array<{ label: string; hosts: string[] }>;
    expect(l2.find((c) => c.label === "conn_cal_ical")!.hosts).toEqual([]);
    expect(l2.length).toBe(l.length);
  });

  it("dataInventory và wipePreview trả danh sách (không xóa gì)", () => {
    const before = listAll(sb.dataDir);
    expect(call("priv:dataInventory").length).toBeGreaterThan(10);
    expect(call("priv:wipePreview").some((i: { action: string }) => i.action === "elsewhere")).toBe(true);
    expect(listAll(sb.dataDir)).toEqual(before);
  });

  it("wipe TỪ CHỐI nếu không có {confirm: true}; không xóa gì và không gọi afterWipe", async () => {
    const before = listAll(sb.dataDir);
    for (const a of [undefined, {}, { confirm: "true" }, { confirm: 1 }, "confirm", 7]) {
      expect(await call("priv:wipe", a), JSON.stringify(a)).toMatchObject({ ok: false, removed: 0, restart: false, error: "confirm-required" });
    }
    expect(listAll(sb.dataDir)).toEqual(before);
    expect(after).toBe(0);
  });

  it("wipe({confirm:true}) xóa, trả restart:true, gọi afterWipe một lần, không lộ trường nội bộ", async () => {
    const r = await call("priv:wipe", { confirm: true });
    expect(r).toMatchObject({ ok: true, restart: true });
    expect(r.removed).toBeGreaterThan(10);
    expect(Object.keys(r).sort()).toEqual(["bytes", "ok", "removed", "restart"]);
    expect(after).toBe(1);
    expect(existsSync(join(sb.dataDir, "token"))).toBe(false);
  });

  it("exportData có dir: ghi bản xuất; không có dir: mở hộp thoại; hủy → cancelled; dir sai → lỗi, không mở hộp thoại", async () => {
    const dl = join(sb.root, "dl"); mkdirSync(dl);
    const a = await call("priv:exportData", { dir: dl });
    expect(a.ok).toBe(true);
    expect(readFileSync(join(a.dir, "manifest.json"), "utf8")).toContain("Agent Island");
    // hộp thoại
    picks.push(null);
    expect(await call("priv:exportData")).toEqual({ ok: false, error: "cancelled" });
    picks.push(dl);
    const b = await call("priv:exportData", {});
    expect(b.ok).toBe(true);
    expect(b.dir).not.toBe(a.dir);
    picks.push(dl);
    expect(await call("priv:exportData", { dir: 5 })).toEqual({ ok: false, error: "bad-arg" });
    expect(picks).toEqual([dl]); // tham số sai không được chạm hộp thoại
    expect(await call("priv:exportData", { dir: sb.dataDir })).toEqual({ ok: false, error: "dest-inside-data" });
    expect(await call("priv:exportData", { dir: "relative" })).toEqual({ ok: false, error: "not-absolute" });
  });

  it("xuất và xóa không chạy chồng nhau (busy)", async () => {
    let release!: () => void;
    install({ chooseDir: () => new Promise((r) => { release = () => r(null); }) });
    const first = call("priv:exportData");
    const second = await call("priv:exportData", { dir: sb.outside });
    const wipe = await call("priv:wipe", { confirm: true });
    expect(second).toEqual({ ok: false, error: "busy" });
    expect(wipe).toMatchObject({ ok: false, error: "busy" });
    release();
    expect(await first).toEqual({ ok: false, error: "cancelled" });
  });

  it("nhật ký không bao giờ chứa đường dẫn đầy đủ hay tên tệp của người dùng", async () => {
    const dl = join(sb.root, "dl"); mkdirSync(dl);
    await call("priv:exportData", { dir: dl });
    await call("priv:exportData", { dir: sb.dataDir });
    await call("priv:wipe", { confirm: true });
    expect(logs.length).toBe(3);
    const all = logs.join("\n");
    expect(all).not.toContain(sb.root);
    expect(all).not.toContain("dl");
    expect(all).not.toMatch(/[A-Za-z]:\\|\/Users\//);
    for (const name of ["token", "tasks.json", "conversations"]) expect(all).not.toContain(name);
  });
});
