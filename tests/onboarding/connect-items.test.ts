import { describe, expect, it } from "vitest";
import { buildEnv, bulkTargets, connectCounts, connectPlan, isLinkOnly, type ConnectEnv } from "../../src/renderer/onboarding/connectItems";
import { CONNECT_IDS, initialState } from "../../src/renderer/onboarding/model";
import type { ConnectSnapshot } from "../../src/renderer/onboarding/onbApi";

const BASE: ConnectEnv = {
  windows: true, claude: { found: true, installed: false }, codex: { found: true, installed: false, nodeMissing: false }, notif: { on: false },
  autostart: { canRegister: true, on: false, blocked: false }, mic: { devices: 2, permission: "prompt" }, calendar: { on: false, accounts: 0 }, inbox: { available: true, on: true, sources: 0 },
};
const picked = initialState().connect;
const ids = (e: ConnectEnv, p = picked) => connectPlan(e, p).items.map((i) => i.id);

describe("danh sách mục Kết nối nhanh", () => {
  it("máy đầy đủ: hiện đủ mọi mục theo thứ tự CONNECT_IDS, không ẩn mục nào", () => {
    const plan = connectPlan(BASE, picked);
    expect(plan.items.map((i) => i.id)).toEqual([...CONNECT_IDS]);
    expect(plan.hidden).toEqual([]);
  });

  it("đề xuất = bật một chạm, an toàn: khởi động, Claude, Codex, thông báo; mic/lịch/hộp thư chỉ là đường vào", () => {
    const rec = connectPlan(BASE, picked).items.filter((i) => i.recommended).map((i) => i.id);
    expect(rec).toEqual(["autostart", "claude", "codex", "notif"]);
    expect(bulkTargets(connectPlan(BASE, picked))).toEqual(["autostart", "claude", "codex", "notif"]);
    expect(CONNECT_IDS.filter(isLinkOnly)).toEqual(["calendar", "inbox"]);
  });

  it("Bật tất cả bỏ qua mục đã bật và mục người dùng chọn Để sau", () => {
    const env: ConnectEnv = { ...BASE, autostart: { canRegister: true, on: true, blocked: false }, claude: { found: true, installed: true } };
    const later = { ...picked, notif: "skipped" as const };
    const plan = connectPlan(env, later);
    expect(plan.items.find((i) => i.id === "autostart")?.done).toBe(true);
    expect(plan.items.find((i) => i.id === "notif")?.later).toBe(true);
    expect(bulkTargets(plan)).toEqual(["codex"]);
    expect(connectCounts(plan)).toEqual({ on: 2, total: 7 });
  });

  it("Claude Code: chắc chắn không có thì ẩn kèm lý do; chưa đọc được (null) thì vẫn hiện; đã cài hook thì luôn hiện", () => {
    expect(connectPlan({ ...BASE, claude: { found: false, installed: false } }, picked).hidden).toEqual([{ id: "claude", reason: "noClaude" }]);
    expect(ids({ ...BASE, claude: { found: null, installed: false } })).toContain("claude");
    expect(ids({ ...BASE, claude: { found: false, installed: true } })).toContain("claude");
  });

  it("Codex: không thấy → ẩn; thiếu Node.js → ẩn kèm lý do; không đọc được trạng thái → hiện nhưng không vào 'bật tất cả'", () => {
    expect(connectPlan({ ...BASE, codex: { found: false, installed: false, nodeMissing: false } }, picked).hidden[0]).toEqual({ id: "codex", reason: "noCodex" });
    expect(connectPlan({ ...BASE, codex: { found: true, installed: false, nodeMissing: true } }, picked).hidden[0]).toEqual({ id: "codex", reason: "noNode" });
    const unknown = connectPlan({ ...BASE, codex: null }, picked);
    expect(unknown.items.find((i) => i.id === "codex")?.recommended).toBe(false);
    expect(bulkTargets(unknown)).not.toContain("codex");
  });

  it("khởi động cùng Windows: bản chưa cài (dev/di động) thì ẩn, bị tắt trong Windows thì không ép bật lại", () => {
    expect(connectPlan({ ...BASE, autostart: { canRegister: false, on: false, blocked: false } }, picked).hidden).toEqual([{ id: "autostart", reason: "noAutostart" }]);
    const blocked = connectPlan({ ...BASE, autostart: { canRegister: true, on: false, blocked: true } }, picked);
    const item = blocked.items.find((i) => i.id === "autostart");
    expect(item?.done).toBe(false);
    expect(item?.recommended).toBe(false);
    expect(bulkTargets(blocked)).not.toContain("autostart");
  });

  it("không phải Windows: ẩn thông báo và khởi động; không có micro: ẩn mic; không có module hộp thư: ẩn", () => {
    const hidden = connectPlan({ ...BASE, windows: false, mic: { devices: 0, permission: "unknown" }, inbox: { available: false, on: false, sources: null } }, picked).hidden;
    expect(hidden.map((h) => `${h.id}:${h.reason}`)).toEqual(["autostart:notWindows", "notif:notWindows", "mic:noMic", "inbox:noInbox"]);
  });

  it("mic xong khi quyền granted và có thiết bị; lịch/hộp thư xong khi đã bật module VÀ có tài khoản/nguồn", () => {
    const done = (e: ConnectEnv, id: string) => connectPlan(e, picked).items.find((i) => i.id === id)?.done;
    expect(done({ ...BASE, mic: { devices: 1, permission: "granted" } }, "mic")).toBe(true);
    expect(done({ ...BASE, mic: { devices: 1, permission: "denied" } }, "mic")).toBe(false);
    expect(done({ ...BASE, calendar: { on: true, accounts: 0 } }, "calendar")).toBe(false);
    expect(done({ ...BASE, calendar: { on: true, accounts: 2 } }, "calendar")).toBe(true);
    expect(done({ ...BASE, inbox: { available: true, on: true, sources: 1 } }, "inbox")).toBe(true);
    expect(done({ ...BASE, inbox: { available: true, on: false, sources: 1 } }, "inbox")).toBe(false);
  });

  it("'Để sau' chỉ có nghĩa khi mục chưa xong", () => {
    const env: ConnectEnv = { ...BASE, claude: { found: true, installed: true } };
    const item = connectPlan(env, { ...picked, claude: "skipped" }).items.find((i) => i.id === "claude");
    expect(item).toMatchObject({ done: true, later: false });
  });
});

describe("buildEnv từ ảnh chụp hệ thống", () => {
  const snap = (over: Partial<ConnectSnapshot> = {}): ConnectSnapshot => ({
    env: { windows: true, autostart: { canRegister: true, on: true, blocked: false }, claudeDir: false },
    claudeCli: false, codex: { found: true, installed: false, partial: false, version: "1.0", nodeMissing: false },
    mic: { devices: 1, permission: "granted" }, calendarCount: 1, inboxSources: 0, ...over,
  });
  const flags = { claudeHookInstalled: false, notifOn: false, modules: { calendar: true, inbox: true } as Record<string, boolean> };

  it("Claude có khi có lệnh claude HOẶC thư mục ~/.claude; cả hai nguồn lỗi thì chưa rõ", () => {
    expect(buildEnv(snap({ claudeCli: true }), flags).claude.found).toBe(true);
    expect(buildEnv(snap({ claudeCli: false, env: { windows: true, autostart: { canRegister: true, on: false, blocked: false }, claudeDir: true } }), flags).claude.found).toBe(true);
    expect(buildEnv(snap(), flags).claude.found).toBe(false);
    expect(buildEnv(snap({ claudeCli: null, env: null }), flags).claude.found).toBeNull();
    expect(buildEnv(null, flags).claude.found).toBeNull();
  });

  it("chưa có ảnh chụp: giá trị an toàn (không bật gì, khởi động không đăng ký được)", () => {
    const e = buildEnv(null, flags);
    expect(e.autostart).toEqual({ canRegister: false, on: false, blocked: false });
    expect(e.codex).toBeNull();
    expect(e.mic).toEqual({ devices: null, permission: "unknown" });
  });

  it("cờ cài đặt (hook đã cài, thông báo bật, module) và kết quả thử mic được gộp vào", () => {
    const e = buildEnv(snap({ mic: { devices: 1, permission: "prompt" } }), { ...flags, claudeHookInstalled: true, notifOn: true, micChecked: true });
    expect(e.claude.installed).toBe(true);
    expect(e.notif.on).toBe(true);
    expect(e.mic.permission).toBe("granted");
    expect(e.calendar).toEqual({ on: true, accounts: 1 });
    expect(e.inbox.available).toBe(true);
    expect(buildEnv(snap(), { ...flags, modules: {} }).inbox.available).toBe(false);
  });
});
