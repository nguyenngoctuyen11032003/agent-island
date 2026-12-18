import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HEALTH_CHANNELS, PREVIEW_EXCERPT, type DiagApp } from "../../../src/core/health-diag";
import { parseDiagArg, registerHealthChannels, type HealthDeps } from "../../../src/main/health/ipc";
import { readLogs, tailLines } from "../../../src/main/health/logs";
import { writeAtomic } from "../../../src/main/safe-fs";
import { makeRng } from "../_pbt";

const APP: DiagApp = { version: "1.0.0", electron: "45", chrome: "140", node: "24", platform: "win32", osRelease: "10", arch: "x64", locale: "vi", uptimeSec: 5 };
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-health-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const rnd = (n: number) => { const r = makeRng(42 + n); return Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[r.int(0, 35)]).join(""); };

function setup(over: Partial<HealthDeps> = {}, seedToken = `sk-${rnd(40)}`) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const logs: string[] = [];
  const picks: Array<string | null> = [];
  const deps: HealthDeps = {
    now: () => Date.UTC(2026, 11, 18), app: () => APP,
    processes: () => [{ pid: 1, type: "Browser", workingSetMB: 60, cpuPercent: 0.1 }],
    modules: () => [{ id: "agents", status: "running", busyMsPerMin: 3, permissions: [] }],
    sources: () => [{ id: "gmail", label: "Gmail", status: "ok" }],
    config: () => ({ language: "vi", apiKey: seedToken, note: seedToken }),
    logs: () => [{ name: "main.log", lines: [`ERROR dùng khóa ${seedToken}`] }],
    recoveries: () => [], homes: () => [dir], userName: () => "",
    chooseSavePath: async () => picks.shift() ?? null,
    writeFile: (p, d) => writeAtomic(p, d, { backup: false }),
    log: (m) => logs.push(m), ...over,
  };
  registerHealthChannels({ handle: (ch, fn) => { handlers.set(ch, fn as never); } }, deps);
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a) as Promise<any>;
  return { call, handlers, logs, picks, seedToken };
}

describe("tham số health:* (unknown, kiểm chặt)", () => {
  it("chấp nhận rỗng/đúng dạng; từ chối khóa lạ, sai kiểu, fps ngoài khoảng, không phải đối tượng", () => {
    expect(parseDiagArg(undefined)).toEqual({ includeLogs: true });
    expect(parseDiagArg({ includeLogs: false, fps: 59.9 })).toEqual({ includeLogs: false, fps: 59.9 });
    for (const bad of [5, "x", [], { path: "C:\\x" }, { includeLogs: "yes" }, { fps: -1 }, { fps: 1001 }, { fps: Number.NaN }, { fps: "60" }, { includeLogs: true, extra: 1 }]) expect(parseDiagArg(bad), JSON.stringify(bad)).toBeNull();
  });
  it("đăng ký đúng các kênh của hợp đồng; tham số xấu → từ chối, không ném", async () => {
    const t = setup();
    expect([...t.handlers.keys()].sort()).toEqual([...HEALTH_CHANNELS].sort());
    expect(await t.call("health:snapshot", { path: "x" })).toBeNull();
    expect(await t.call("health:preview", 7)).toEqual({ ok: false, error: "bad-arg" });
    expect(await t.call("health:export", { includeLogs: 1 })).toEqual({ ok: false, error: "bad-arg" });
  });
});

describe("health:snapshot / preview", () => {
  it("snapshot: số đo + cảnh báo, KHÔNG có cấu hình/nhật ký", async () => {
    const t = setup({ processes: () => [{ pid: 1, type: "Browser", workingSetMB: 200, cpuPercent: 1 }] });
    const s = await t.call("health:snapshot", { fps: 58 });
    expect(s).toMatchObject({ totalWorkingSetMB: 200, fps: 58, sources: [{ id: "gmail" }], modules: [{ id: "agents", busyMsPerMin: 3 }] });
    expect(s.alerts.map((a: { id: string }) => a.id)).toContain("ram-total");
    expect(JSON.stringify(s)).not.toContain(t.seedToken);
    expect(s.config).toBeUndefined(); expect(s.logs).toBeUndefined();
  });
  it("preview: thống kê đã che + đoạn đầu ≤ 16 KB, không chứa token; includeLogs=false bỏ nhật ký", async () => {
    const t = setup();
    const p = await t.call("health:preview", {});
    expect(p.ok).toBe(true); expect(p.excerpt.length).toBeLessThanOrEqual(PREVIEW_EXCERPT);
    expect(p.redaction.strings).toBeGreaterThan(0);
    expect(p.excerpt).not.toContain(t.seedToken);
    expect(p.excerpt).toContain("main.log");
    const p2 = await t.call("health:preview", { includeLogs: false });
    expect(p2.excerpt).not.toContain("main.log");
  });
  it("nguồn dữ liệu bị lỗi/ném → vẫn trả ảnh chụp (phần đó rỗng), có ghi log, không ném", async () => {
    const t = setup({ sources: () => { throw new Error("inbox chưa sẵn sàng"); }, modules: async () => { throw new Error("x"); } });
    const s = await t.call("health:snapshot");
    expect(s.sources).toEqual([]); expect(s.modules).toEqual([]);
    expect(t.logs.length).toBe(2);
  });
});

describe("health:export", () => {
  it("người dùng chọn nơi lưu → ghi đúng một file JSON hợp lệ, đã che, không để .tmp; không ghi gì khác", async () => {
    const t = setup();
    const out = join(dir, "chan-doan.json");
    t.picks.push(out);
    const r = await t.call("health:export", {});
    expect(r).toMatchObject({ ok: true, path: out });
    const text = readFileSync(out, "utf8");
    expect(JSON.parse(text).schema).toBe("agent-island-diagnostics");
    expect(text).not.toContain(t.seedToken);
    expect(r.bytes).toBe(Buffer.byteLength(text));
    expect(readdirSync(dir)).toEqual(["chan-doan.json"]);
    expect(t.logs.join("\n")).not.toContain(dir); // log không ghi đường dẫn đầy đủ
  });
  it("tên gợi ý chỉ có ngày; người dùng hủy → không ghi file nào", async () => {
    let asked = "";
    const t = setup({ chooseSavePath: async (n) => { asked = n; return null; } });
    expect(await t.call("health:export")).toEqual({ ok: false, canceled: true });
    expect(asked).toBe("agent-island-chan-doan-2026-12-18.json");
    expect(readdirSync(dir)).toEqual([]);
  });
  it("ghi lỗi (đường dẫn không ghi được) → write-failed, không ném, không để rác", async () => {
    const t = setup();
    writeFileSync(join(dir, "chặn"), "x");
    t.picks.push(join(dir, "chặn", "con", "x.json")); // cha là một FILE
    expect(await t.call("health:export")).toEqual({ ok: false, error: "write-failed" });
    expect(readdirSync(dir)).toEqual(["chặn"]);
  });
  it("hộp thoại lỗi → no-dialog; gọi chồng khi đang xuất → busy; xuất xong gọi lại được", async () => {
    const t1 = setup({ chooseSavePath: async () => { throw new Error("không có cửa sổ"); } });
    expect(await t1.call("health:export")).toEqual({ ok: false, error: "no-dialog" });
    let release!: (p: string | null) => void;
    const t2 = setup({ chooseSavePath: () => new Promise((res) => { release = res; }) });
    const first = t2.call("health:export");
    await new Promise((r) => setTimeout(r, 5));
    expect(await t2.call("health:export")).toEqual({ ok: false, error: "busy" });
    release(null);
    expect(await first).toEqual({ ok: false, canceled: true });
    const second = t2.call("health:export"); await new Promise((r) => setTimeout(r, 5)); release(null);
    expect(await second).toEqual({ ok: false, canceled: true });
  });
  it("gói xuất ra chứa sự cố khôi phục dữ liệu (liên kết với safe-fs)", async () => {
    const t = setup({ recoveries: () => [{ at: 5, label: "settings", kind: "restored", from: "bak", problem: "truncated" }] });
    t.picks.push(join(dir, "o.json"));
    await t.call("health:export");
    expect(JSON.parse(readFileSync(join(dir, "o.json"), "utf8")).dataRecoveries[0]).toMatchObject({ label: "settings", kind: "restored" });
  });
});

describe("đọc đuôi nhật ký", () => {
  it("lấy N dòng cuối, bỏ dòng đầu bị cắt dở khi file lớn hơn giới hạn; file thiếu → []", () => {
    const f = join(dir, "main.log");
    writeFileSync(f, Array.from({ length: 2000 }, (_, i) => `dòng ${i} ${"x".repeat(40)}`).join("\n") + "\n");
    const lines = tailLines(f, 4096, 50);
    expect(lines).toHaveLength(50);
    expect(lines.at(-1)).toContain("dòng 1999");
    expect(lines.every((l) => /^dòng \d+ x{40}$/.test(l))).toBe(true);
    expect(tailLines(join(dir, "none.log"))).toEqual([]);
    writeFileSync(join(dir, "empty.log"), ""); expect(tailLines(join(dir, "empty.log"))).toEqual([]);
  });
  it("readLogs: main.log.1 trước, main.log sau; thiếu thư mục → []", () => {
    mkdirSync(join(dir, "logs"));
    writeFileSync(join(dir, "logs", "main.log"), "b\n"); writeFileSync(join(dir, "logs", "main.log.1"), "a\n");
    expect(readLogs(join(dir, "logs")).map((l) => [l.name, l.lines])).toEqual([["main.log.1", ["a"]], ["main.log", ["b"]]]);
    expect(readLogs(join(dir, "khong-co"))).toEqual([]);
    expect(existsSync(join(dir, "logs"))).toBe(true);
  });
});
