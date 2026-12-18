// Feature "health" nối electron: thử với electron/inbox/paths giả.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ dir: "", savePath: null as string | null, tokenSeed: "" }));
vi.mock("electron", () => ({
  app: {
    getVersion: () => "9.9.9", getLocale: () => "vi", getPath: () => hoisted.dir,
    getAppMetrics: () => [{ pid: 7, type: "Browser", memory: { workingSetSize: 102400, privateBytes: 51200 }, cpu: { percentCPUUsage: 0.4, idleWakeupsPerSecond: 1 } }],
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showSaveDialog: async () => (hoisted.savePath ? { canceled: false, filePath: hoisted.savePath } : { canceled: true }) },
}));
vi.mock("../../../src/main/modules/inbox", () => ({ getInbox: () => ({ health: () => [{ sourceId: "zalo", label: "Zalo", status: "degraded", reason: "app-notifications-off", reliability: "best-effort", message: "Zalo tắt thông báo" }] }) }));
vi.mock("../../../src/main/paths", () => ({ get DATA_DIR() { return hoisted.dir; } }));

import { register } from "../../../src/main/features/health";
import type { FeatureContext } from "../../../src/main/ipc-registry";
import { emitRecovery, resetRecoveries } from "../../../src/main/safe-fs";
import { DEFAULTS, type Settings } from "../../../src/main/settings";
import { loadFeatures } from "../../../src/main/settings-fragments";

let handlers: Map<string, (...a: unknown[]) => unknown>;
let broadcasts: Array<[string, unknown]>;
const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!(...a) as Promise<any>;
const tok = () => `sk-${Array.from({ length: 40 }, (_, i) => "abcdefghijklmnopqrstuvwxyz0123456789"[(i * 7 + 3) % 36]).join("")}`;

beforeEach(() => {
  hoisted.dir = mkdtempSync(join(tmpdir(), "ai-qa-hfeat-")); hoisted.savePath = null; hoisted.tokenSeed = tok();
  resetRecoveries();
  mkdirSync(join(hoisted.dir, "logs"));
  writeFileSync(join(hoisted.dir, "logs", "main.log"), `ERROR lỗi với khóa ${hoisted.tokenSeed}\nINFO bình thường\n`);
  handlers = new Map(); broadcasts = [];
  const settings = { ...structuredClone(DEFAULTS), features: loadFeatures(undefined) } as Settings;
  const f: FeatureContext = {
    id: "health", settings: () => settings,
    host: { status: () => ({ agents: { status: "running", busyMsPerMin: 4, permissions: ["net"] }, calendar: { status: "error", error: `lỗi ${hoisted.tokenSeed}`, busyMsPerMin: 0, permissions: [] } }) } as never,
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: vi.fn(), broadcast: (ch, d) => { broadcasts.push([ch, d]); }, log: vi.fn(), onSettings: () => () => {},
  };
  register(f);
});
afterEach(() => { resetRecoveries(); rmSync(hoisted.dir, { recursive: true, force: true }); });

describe("feature health", () => {
  it("đăng ký health:snapshot/preview/export", () => {
    expect([...handlers.keys()].sort()).toEqual(["health:export", "health:preview", "health:snapshot"]);
  });
  it("snapshot lấy số đo thật từ app/host/inbox (MB, trạng thái, nguồn)", async () => {
    const s = await call("health:snapshot", {});
    expect(s.processes).toEqual([{ pid: 7, type: "Browser", workingSetMB: 100, privateMB: 50, cpuPercent: 0.4, idleWakeups: 1 }]);
    expect(s.modules.map((m: { id: string }) => m.id).sort()).toEqual(["agents", "calendar"]);
    expect(s.sources[0]).toMatchObject({ id: "zalo", status: "degraded", reason: "app-notifications-off" });
    expect(s.app).toMatchObject({ version: "9.9.9", locale: "vi" });
    expect(s.alerts.map((a: { id: string }) => a.id)).toContain("module-error");
  });
  it("export end-to-end: ghi vào nơi người dùng chọn; gói có log + cấu hình lọc, KHÔNG có token giả đã gieo", async () => {
    hoisted.savePath = join(hoisted.dir, "out.json");
    const r = await call("health:export", {});
    expect(r).toMatchObject({ ok: true, path: hoisted.savePath });
    const text = readFileSync(hoisted.savePath, "utf8");
    const doc = JSON.parse(text);
    expect(text).not.toContain(hoisted.tokenSeed);
    expect(doc.logs.map((l: { name: string }) => l.name)).toEqual(["main.log"]);
    expect(doc.logs[0].lines).toHaveLength(2);
    expect(doc.config).toBeTruthy();
    expect(doc.performance.modules.find((m: { id: string }) => m.id === "calendar").error).not.toContain(hoisted.tokenSeed);
    expect(doc.app.version).toBe("9.9.9");
  });
  it("người dùng hủy hộp thoại → không ghi file", async () => {
    expect(await call("health:export")).toEqual({ ok: false, canceled: true });
  });
  it("kho dữ liệu vừa khôi phục → phát health:recovered; sự cố cũng nằm trong snapshot", async () => {
    emitRecovery({ at: 5, file: "C:\\x\\config.json", label: "settings", kind: "restored", from: "bak", problem: "truncated" });
    expect(broadcasts.at(-1)).toEqual(["health:recovered", { at: 5, label: "settings", kind: "restored", from: "bak", problem: "truncated" }]); // không kèm đường dẫn
    const s = await call("health:snapshot");
    expect(s.recoveries).toHaveLength(1);
    expect(s.alerts.some((a: { id: string }) => a.id === "data-recovered")).toBe(true);
  });
});
