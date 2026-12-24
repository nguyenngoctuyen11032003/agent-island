// Đang điều khiển máy thì chỉ còn con trỏ của trợ lý và bong bóng chat: pha điều khiển cho giao diện, lá chắn chống trợ lý tự bấm trúng
// bong bóng, một lệnh dừng mọi thứ, và hình cắt cửa sổ con trỏ.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { arrowShape, controlPhase, reviewable, reviewHolds, type CuStatusView } from "../../src/core/cu";
import { controlCu, controlOpening, controlRun, controlView, onControlChange } from "../../src/main/cu/control";
import { createShield, SHIELD_RELEASE_MS, type ShieldEnv } from "../../src/main/cu/shield";
import { onStoppedAll, registerStopper, stopEverything } from "../../src/main/app/stop-all";

vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, screen: {} }));

const status = (session: Record<string, unknown> | null): CuStatusView =>
  ({ supported: true, enabled: true, canStart: false, blocker: null, hotkey: "Ctrl+Alt+Shift+S", lastStop: null, prompt: null, session: session ? { id: "s", state: "armed", level: "ask-high", startedAt: 0, actionCount: 0, current: null, pauseReason: null, stopReason: null, prompt: null, ...session } : null }) as CuStatusView;
const run = (o: Record<string, unknown> = {}) => ({ state: "running", computer: false, cu: false, ...o }) as never;

describe("pha điều khiển máy (giao diện thu về bong bóng, bấm vào là dừng)", () => {
  it.each([
    ["không có gì", status(null), null, false, "idle"],
    ["phiên mở mà không ai làm gì", status({}), null, false, "idle"],
    ["đang mở phiên", status(null), null, true, "working"],
    ["đang thao tác, kể cả khi lượt chat đã xong", status({ state: "running", current: "Nhấp chuột" }), null, false, "working"],
    ["đang chờ duyệt việc rủi ro", status({ state: "running", prompt: { id: "p" } }), null, false, "working"],
    ["việc thao tác máy đang chạy giữa hai bước", status({}), run({ computer: true, state: "starting" }), false, "working"],
    ["việc làm chung có đánh dấu, đã thao tác", status({ state: "running" }), run({ cu: true }), false, "working"],
    ["việc làm chung có đánh dấu, chưa đụng tới máy: vẫn phải có viên để bấm dừng", status({}), run({ cu: true }), false, "working"],
    ["việc có đánh dấu đã xong lượt, đang chờ tin tiếp", status({}), run({ cu: true, state: "followup" }), false, "idle"],
    ["việc chat không liên quan dù phiên còn mở", status({}), run(), false, "idle"],
    ["việc đã xong", status({}), run({ computer: true, state: "done" }), false, "idle"],
    ["đang nhường người dùng", status({ state: "paused" }), run({ computer: true }), false, "paused"],
    ["phiên đã dừng", status({ state: "stopped", current: "x" }), run({ computer: true }), false, "idle"],
  ])("%s", (_n, cu, r, opening, want) => {
    expect(controlPhase({ cu: cu as CuStatusView, run: r, opening: opening as boolean })).toBe(want);
  });

  it("chỉ báo khi pha đổi; người nghe lỗi không làm hỏng người khác", () => {
    const seen: string[] = [];
    const off1 = onControlChange(() => { throw new Error("x"); });
    const off2 = onControlChange((v) => seen.push(v.phase));
    controlOpening(true); controlOpening(true); controlOpening(false);
    controlCu(status({ state: "paused" })); controlRun(run({ computer: true })); controlCu(status(null));
    expect(seen).toEqual(["working", "idle", "paused", "idle"]);
    expect(controlView()).toEqual({ phase: "idle" });
    off1(); off2();
  });
});

describe("lá chắn: cú bấm của trợ lý không rơi vào bong bóng chat", () => {
  function rig(bounds: { x: number; y: number; width: number; height: number } | null = { x: 100, y: 0, width: 200, height: 120 }) {
    const set: boolean[] = []; let cursor = { x: 0, y: 0 };
    const env: ShieldEnv = { bounds: () => bounds, toDip: (p) => ({ x: p.x / 2, y: p.y / 2 }), cursor: () => cursor, set: (on) => set.push(on), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    return { set, shield: createShield(env), move: (x: number, y: number) => { cursor = { x, y }; } };
  }
  it("điểm (pixel vật lý) nằm trong khung sau khi quy đổi sang DIP thì cho xuyên; ngoài khung thì không đụng", () => {
    const x = rig(); x.shield.arm({ x: 900, y: 900 }); x.shield.arm({ x: 10, y: 10 }); expect(x.set).toEqual([]);
    x.shield.arm({ x: 300, y: 100 }); expect(x.set).toEqual([true]);
  });
  it("nhấp tại con trỏ: xét vị trí con trỏ", () => {
    const x = rig(); x.move(150, 50); x.shield.arm(null); expect(x.set).toEqual([true]);
  });
  it("giữ nguyên qua các điểm kế tiếp của một cú kéo; chỉ trả lại sau khi nhả, trễ một nhịp; chạm lại thì huỷ việc trả", () => {
    vi.useFakeTimers();
    try {
      const x = rig(); x.shield.arm({ x: 300, y: 100 }); x.shield.arm({ x: 900, y: 900 }); expect(x.set).toEqual([true]);
      x.shield.release(); vi.advanceTimersByTime(SHIELD_RELEASE_MS - 1); x.shield.arm({ x: 300, y: 100 }); vi.advanceTimersByTime(SHIELD_RELEASE_MS * 3); expect(x.set).toEqual([true, true]);
      x.shield.release(); x.shield.release(); vi.advanceTimersByTime(SHIELD_RELEASE_MS); expect(x.set).toEqual([true, true, false]);
    } finally { vi.useRealTimers(); }
  });
  it("không có cửa sổ đang hiện: không làm gì", () => {
    const x = rig(null); x.shield.arm({ x: 300, y: 100 }); x.shield.release(); expect(x.set).toEqual([]);
  });
});

describe("cửa sổ island: lá chắn thắng mọi lệnh của renderer, rồi trả đúng trạng thái renderer muốn", () => {
  async function island() {
    vi.resetModules();
    const w = await import("../../src/main/window");
    const calls: boolean[] = []; let focused = true, focusable = true, blurred = 0;
    const sent: string[] = [];
    const win = { webContents: { send: (c: string) => sent.push(c) }, isDestroyed: () => false, isVisible: () => true, setShape: () => undefined, getBounds: () => ({ x: 0, y: 0, width: 660, height: 820 }), setIgnoreMouseEvents: (v: boolean) => calls.push(v), isFocusable: () => focusable, isFocused: () => focused, blur: () => { focused = false; blurred++; }, setFocusable: (v: boolean) => { focusable = v; } } as never;
    return { w, win, calls, sent, state: () => ({ focusable, blurred }) };
  }
  it("đang che: renderer đòi nhận chuột cũng không được; nhả che thì theo ý renderer mới nhất", async () => {
    const x = await island();
    x.w.setIslandIgnore(x.win, false); x.w.shieldIsland(x.win, true); x.w.setIslandIgnore(x.win, false); expect(x.calls).toEqual([false, true]);
    x.w.shieldIsland(x.win, true); x.w.shieldIsland(x.win, false); expect(x.calls).toEqual([false, true, false]);
  });
  it("nhả che thì bảo renderer dò lại con trỏ: lúc che nó không nhận chuột, con trỏ đứng yên trên viên sẽ không có mousemove nào", async () => {
    const x = await island();
    x.w.shieldIsland(x.win, true); expect(x.sent).toEqual([]);
    x.w.shieldIsland(x.win, false); x.w.shieldIsland(x.win, false); expect(x.sent).toEqual(["island:retest"]);
  });
  it("bỏ hình dạng cửa sổ (thu về Orb) thì quên lần báo con trỏ cũ: không còn coi là đang trên bong bóng ở cả khung cửa sổ", async () => {
    const x = await island();
    x.w.noteIslandHit(true); x.w.setIslandShape(x.win, { left: 100, top: 0, right: 300, bottom: 40 }); x.w.setIslandShape(x.win, null);
    expect(x.w.islandUnderPointer(x.win, { x: 10, y: 10 })).toBe(false);
    x.w.noteIslandHit(true); x.w.setIslandShape(x.win, null); // gọi lại khi đang ở Orb: giữ lần báo mới
    expect(x.w.islandUnderPointer(x.win, { x: 10, y: 10 })).toBe(true);
  });
  it("con trỏ người dùng có đang trên bong bóng: theo island:hit; bỏ tiêu điểm bàn phím một lần", async () => {
    const x = await island();
    expect(x.w.islandUnderPointer(x.win, { x: 10, y: 10 })).toBe(false);
    x.w.noteIslandHit(true); expect(x.w.islandUnderPointer(x.win, { x: 10, y: 10 })).toBe(true); expect(x.w.islandUnderPointer(x.win, { x: 2000, y: 10 })).toBe(false);
    x.w.dropKeyboard(x.win); x.w.dropKeyboard(x.win); expect(x.state()).toEqual({ focusable: false, blurred: 1 });
  });
});

describe("một lệnh dừng mọi thứ", () => {
  it("nhả máy trước, rồi việc, rồi câu trả lời; một bên lỗi không cản bên còn lại; báo giao diện sau cùng", () => {
    const log: string[] = [];
    const offs = [
      registerStopper("chat", () => log.push("chat")),
      registerStopper("cu", () => { log.push("cu"); throw new Error("x"); }),
      registerStopper("agent", () => log.push("agent")),
      onStoppedAll(() => log.push("ui")),
    ];
    stopEverything();
    expect(log).toEqual(["cu", "agent", "chat", "ui"]);
    for (const off of offs) off();
    log.length = 0; stopEverything(); expect(log).toEqual([]);
  });
});

describe("cửa sổ con trỏ chỉ còn đúng hình mũi tên", () => {
  it("các dải 1 px quanh đầu nhọn; diện tích rất nhỏ so với hộp chứa", () => {
    const rows = arrowShape(40, 30);
    expect(rows.length).toBeGreaterThan(12); expect(rows.every((r) => r.height === 1 && r.width > 0)).toBe(true);
    expect(rows.some((r) => r.y === 30 && r.x <= 40 && r.x + r.width > 40)).toBe(true);
    for (const r of rows) { expect(r.x).toBeGreaterThanOrEqual(36); expect(r.x + r.width).toBeLessThanOrEqual(55); expect(r.y).toBeGreaterThanOrEqual(28); expect(r.y).toBeLessThanOrEqual(49); }
    expect(rows.reduce((n, r) => n + r.width, 0)).toBeLessThan(19 * 21);
  });
});

describe("\"Xem chi tiết\" thẻ quyền trong lúc điều khiển máy", () => {
  const perms = [{ id: 1, sessionId: "abc" }, { id: 2, sessionId: "work:w1" }];
  it("chỉ thẻ của chính việc đang chạy mới được bung island", () => {
    expect(perms.filter(reviewable).map((p) => p.id)).toEqual([2]);
  });
  it("còn hiệu lực khi thẻ còn chờ; thẻ xong hoặc có việc rủi ro cao chờ duyệt ở bong bóng thì hết", () => {
    expect(reviewHolds(2, perms, null)).toBe(true);
    expect(reviewHolds(null, perms, null)).toBe(false);
    expect(reviewHolds(9, perms, null)).toBe(false);
    expect(reviewHolds(2, perms, { id: "p1" })).toBe(false);
  });
  it("App dùng đúng hai luật này, quên thẻ đã xong, và dò lại con trỏ khi main bảo", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain("reviewHolds(reviewId,");
    expect(app).toMatch(/if \(reviewId !== null && snap && !reviewing\) setReviewId\(null\)/);
    expect(app).toContain("permissions.find(reviewable)");
    expect(app).toContain("window.island.onRetest(retest)");
    expect(readFileSync("src/main/preload.ts", "utf8")).toContain('onRetest: on("island:retest")');
    expect(readFileSync("src/main/features/cu.ts", "utf8")).toContain('controlling: () => controlView().phase !== "idle"');
  });
});
