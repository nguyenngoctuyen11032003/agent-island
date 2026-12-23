// Công cụ `computer` (khớp computer_20251124): định tuyến qua người gác, thông tin không gian toạ độ cho MCP, lệnh helper mới, nhả chuột khi dừng phiên.
import { request } from "node:http";
import { describe, expect, it, vi, afterEach } from "vitest";
import { CuSession, RateLimiter, type CuAuditRecord, type FocusInfo } from "../../src/core/cu";
import { createGuard, type CuExecutor, type GuardDeps } from "../../src/main/cu/guard";
import { CU_HELPER_SCRIPT } from "../../src/main/cu/helper-script";
import { makeFastCapture } from "../../src/main/cu/fastcap";
import { startCuServer, type CuServer } from "../../src/main/cu/server";

function rig(o: { info?: { width: number; height: number } | null } = {}) {
  const clock = { t: 1_000_000 };
  const sess = new CuSession({ id: "abcdef123456", level: "ask-high", now: clock.t, durationMs: 30 * 60_000 });
  const executed: string[] = []; const approvals: string[] = []; const audit: CuAuditRecord[] = []; let userChecks = 0; let focusChecks = 0;
  const ex: CuExecutor = {
    execute: vi.fn(async (a) => { executed.push(a.type); return { text: "ok" }; }),
    focusInfo: vi.fn(async (): Promise<FocusInfo | null> => { focusChecks++; return null; }),
    userState: vi.fn(async () => { userChecks++; return { user: false, secure: false }; }),
    mark: vi.fn(async () => undefined),
    ...(o.info !== undefined ? { info: () => o.info! } : {}),
  };
  const deps: GuardDeps = {
    session: () => sess, executor: ex, limiter: new RateLimiter({ maxPerMin: 600, minGapMs: 0 }),
    approve: async (p) => { approvals.push(p.title); return "deny"; }, audit: (r) => audit.push(r), now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, lang: () => "en",
    current: () => undefined, userInput: () => undefined, stop: () => undefined, accepted: () => { sess.noteAction(clock.t); },
  };
  return { g: createGuard(deps), executed, approvals, audit, checks: () => ({ user: userChecks, focus: focusChecks }) };
}
const C = (action: string, rest: Record<string, unknown> = {}) => ({ action, ...rest });

describe("guard: công cụ computer", () => {
  it("định tuyến đủ các action; hành động thấp (cursor_position, zoom) KHÔNG hỏi và không kiểm 'người chạm máy'", async () => {
    const r = rig();
    for (const a of [C("screenshot"), C("cursor_position"), C("zoom", { region: [0, 0, 10, 10] }), C("mouse_move", { coordinate: [1, 1] }), C("scroll", { scroll_direction: "down" }), C("wait", { duration: 0 })]) expect((await r.g.handle("computer", a)).ok, a.action).toBe(true);
    expect(r.executed).toEqual(["screenshot", "cursor_position", "zoom", "move", "scroll", "wait"]);
    expect(r.approvals).toEqual([]);
  });
  it("nhấn/nhả chuột, hold_key, triple_click, kéo: là hành động CÓ tác dụng → kiểm người chạm máy + ô focus; cao thì hỏi", async () => {
    const r = rig();
    for (const a of [C("left_mouse_down", { coordinate: [1, 1] }), C("left_mouse_up"), C("triple_click", { coordinate: [1, 1] }), C("left_click_drag", { coordinate: [2, 2] }), C("hold_key", { text: "shift", duration: 0.1 })]) expect((await r.g.handle("computer", a)).ok, a.action).toBe(true);
    expect(r.executed).toEqual(["mouse_button", "mouse_button", "click", "drag", "hold_key"]);
    expect(r.checks()).toEqual({ user: 5, focus: 5 });
    const res = await r.g.handle("computer", C("hold_key", { text: "alt+F4", duration: 1 }));
    expect(res).toMatchObject({ ok: false, code: "denied" }); expect(r.approvals).toHaveLength(1);
    expect(await r.g.handle("computer", C("key", { text: "a Return Super_L+l" }))).toMatchObject({ ok: false, code: "blocked" });
    expect(r.executed).toHaveLength(5);
  });
  it("lỗi cho model nêu danh sách hợp lệ/kích thước để tự sửa; công cụ rời rạc cũ không còn", async () => {
    const r = rig();
    expect(await r.g.handle("computer", C("left_click", { x: 1, y: 2 }))).toMatchObject({ ok: false, code: "invalid", message: expect.stringMatching(/unknown field "x".*accepts: action, coordinate, text/) });
    expect(await r.g.handle("click", { x: 1, y: 1 })).toMatchObject({ ok: false, code: "invalid" });
    expect(await r.g.handle("computer", C("nope"))).toMatchObject({ message: expect.stringMatching(/action must be one of: screenshot, cursor_position/) });
    expect(r.executed).toEqual([]);
  });
  it("info(): kích thước ảnh từ executor; executor không có info → null", () => {
    expect(rig({ info: { width: 1430, height: 804 } }).g.info()).toEqual({ display: { width: 1430, height: 804 } });
    expect(rig().g.info()).toBeNull(); expect(rig({ info: null }).g.info()).toBeNull();
  });
});

let srv: CuServer | null = null;
afterEach(async () => { await srv?.close(); srv = null; });
const get = (port: number, token: string | null, path = "/v1/health") => new Promise<{ status: number; body: string }>((resolve, reject) => {
  const req = request({ host: "127.0.0.1", port, path, method: "GET", headers: { Host: `127.0.0.1:${port}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, setHost: false }, (res) => { let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b })); });
  req.on("error", reject); req.end();
});

describe("máy chủ gác: GET /v1/health cho MCP biết không gian toạ độ", () => {
  it("cần token; trả display (kích thước ảnh) khi có info", async () => {
    srv = await startCuServer({ handle: async () => ({ ok: true, text: "x" }), info: () => ({ display: { width: 1430, height: 804 } }) });
    expect((await get(srv.port, null)).status).toBe(401);
    const r = await get(srv.port, srv.token); expect(r.status).toBe(200); expect(JSON.parse(r.body)).toEqual({ ok: true, display: { width: 1430, height: 804 } });
  });
  it("không có info → vẫn {ok:true}", async () => {
    srv = await startCuServer({ handle: async () => ({ ok: true, text: "x" }) });
    expect(JSON.parse((await get(srv.port, srv.token)).body)).toEqual({ ok: true });
  });
});

describe("helper PowerShell: lệnh mới", () => {
  it("có các lệnh giữ phím, nhấn/nhả chuột, vị trí con trỏ, nhả tất cả; chuột có phím bổ trợ; không dùng -Command", () => {
    for (const c of ["'pos'", "'mbtn'", "'hold'", "'release'", "'click'", "'drag'", "'wheel'"]) expect(CU_HELPER_SCRIPT, c).toContain(c);
    expect(CU_HELPER_SCRIPT).toMatch(/static void ModsDown/); expect(CU_HELPER_SCRIPT).toMatch(/ReleaseAll/);
    expect(CU_HELPER_SCRIPT).toMatch(/\[void\]\[CU\]::ReleaseAll\(\)\s*$/); // hết vòng lặp (stdin đóng) cũng nhả
    expect(CU_HELPER_SCRIPT).not.toMatch(/-Command/);
  });
  it("D-F2: ReleaseAll nhả CẢ phím (kể cả Ctrl/Shift/Alt đang giữ), có kdown/kup theo dõi phím đang giữ, ModsDown/Up cũng ghi nhận", () => {
    const s = CU_HELPER_SCRIPT;
    expect(s).toContain("'kdown'"); expect(s).toContain("'kup'");
    const ra = s.slice(s.indexOf("public static string ReleaseAll()"), s.indexOf("static string J(string s)"));
    expect(ra).toMatch(/heldK/); expect(ra).toMatch(/heldL/); expect(ra).toMatch(/2u \| \(Ext\(/); // key-up của từng phím đang giữ
    expect(s).toMatch(/static void KeysDown[^\n]*heldK\.Add/); expect(s).toMatch(/static void ModsDown[^\n]*KeysDown/); expect(s).toMatch(/heldK\.Remove/); expect(s).toMatch(/static void ModsUp[^\n]*KeysUp/);
    expect(s).not.toMatch(/\?\.\w|\$"/); // C# 5: không ?. và không nội suy chuỗi
  });
  it("kéo nội suy nhiều bước ngắn theo khoảng cách; cuộn gửi từng nấc WHEEL_DELTA 120", () => {
    expect(CU_HELPER_SCRIPT).toMatch(/dist \/ 10\.0/); expect(CU_HELPER_SCRIPT).toMatch(/-120 : 120/);
  });
});

describe("chụp nhanh (GDI trong helper) + dự phòng desktopCapturer", () => {
  const D = { id: 1, x: -100, y: 0, width: 1920, height: 1080, scaleFactor: 1.25, primary: true };
  const F = { display: D, imageWidth: 1430, imageHeight: 804 };
  const mkCap = (reply: (cmd: string, args: ReadonlyArray<string | number>) => Record<string, unknown>) => {
    const calls: Array<[string, ...Array<string | number>]> = [];
    const fb = { capture: vi.fn(async () => ({ hash: 1, encode: () => ({ data: "FB", mimeType: "image/jpeg" as const }) })), captureRegion: vi.fn(async () => ({ data: "FBZ", mimeType: "image/jpeg" as const, width: 1, height: 1 })) };
    const logs: string[] = [];
    const fast = makeFastCapture({ helper: { call: async (cmd, args = []) => { calls.push([cmd, ...args]); return reply(cmd, args) as never; } }, fallback: fb, quality: 90, log: (m) => logs.push(m) });
    return { fast, calls, fb, logs };
  };
  it("cap gửi vùng VẬT LÝ của màn hình (gốc âm ok); encode = enc với đúng kích thước khung, không chụp lại", async () => {
    const m = mkCap((c) => (c === "cap" ? { ok: true, hash: 12345 } : { ok: true, data: "JPEGDATA" }));
    const s = await m.fast.capture(D, F);
    expect(s.hash).toBe(12345); expect(m.calls).toEqual([["cap", -100, 0, 1920, 1080]]);
    expect(await s.encode()).toEqual({ data: "JPEGDATA", mimeType: "image/jpeg" }); expect(m.calls.at(-1)).toEqual(["enc", 1430, 804, 90]);
    expect(m.calls.filter((c) => c[0] === "cap")).toHaveLength(1); expect(m.fb.capture).not.toHaveBeenCalled();
  });
  it("zoom: vùng vật lý, thu nhỏ theo giới hạn ảnh (≤ 1568 px, ≤ 1,15 MP)", async () => {
    const m = mkCap(() => ({ ok: true, data: "Z" }));
    expect(await m.fast.captureRegion(D, { x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ data: "Z", mimeType: "image/jpeg", width: 1430, height: 804 });
    expect(m.calls.at(-1)).toEqual(["zoom", 0, 0, 1920, 1080, 1430, 804, 90]);
    expect(await m.fast.captureRegion(D, { x: 10, y: 10, width: 300, height: 200 })).toMatchObject({ width: 300, height: 200 }); // nhỏ: giữ độ phân giải gốc
  });
  it("lỗi helper (cap/enc/zoom) → dùng desktopCapturer, ghi log, và các lần sau dùng luôn dự phòng", async () => {
    const m = mkCap(() => ({ ok: false, why: "BitBlt that bai" }));
    const s = await m.fast.capture(D, F); expect(m.fb.capture).toHaveBeenCalledTimes(1); expect(s.hash).toBe(1); expect(m.fast.broken).toBe(true); expect(m.logs[0]).toMatch(/BitBlt/);
    await m.fast.capture(D, F); expect(m.calls.filter((c) => c[0] === "cap")).toHaveLength(1); expect(m.fb.capture).toHaveBeenCalledTimes(2);
    expect(await m.fast.captureRegion(D, { x: 0, y: 0, width: 10, height: 10 })).toMatchObject({ data: "FBZ" });
    const throwing = mkCap(() => { throw new Error("helper chết"); }); await throwing.fast.capture(D, F); expect(throwing.fb.capture).toHaveBeenCalled();
  });
});
