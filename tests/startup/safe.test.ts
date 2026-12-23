import { describe, expect, it } from "vitest";
import {
  beginRun, crashesInWindow, DEFAULT_SAFE_POLICY, decideStartMode, emptyState, enableOne, exitSafe, markClean, markHealthy, moduleLabel, newRun,
  planSafeModules, reapplySafe, safeNotice, sanitizeRunState, SAFE_KEEP, syncSafeWithModules, type RunState, type SafeInfo,
} from "../../src/core/startup-safe";

const MIN = 60_000;
const P = DEFAULT_SAFE_POLICY;

/** Trạng thái sau một lần chạy bắt đầu lúc `t`, rồi (tùy) khỏe/thoát êm. */
function run(state: RunState, t: number, o: { version?: string; healthy?: boolean; clean?: boolean } = {}): RunState {
  const v = o.version ?? "1.0.0";
  const verdict = decideStartMode(state, t, v, P);
  let s = beginRun(state, newRun(`r${t}`, v, 100, t), verdict, P);
  if (o.healthy) s = markHealthy(s, `r${t}`);
  if (o.clean) s = markClean(s, `r${t}`, t + 1000);
  return s;
}

describe("decideStartMode", () => {
  it("chưa có dấu vết → bình thường", () => {
    expect(decideStartMode(emptyState(), 1000, "1.0.0")).toMatchObject({ mode: "normal", reason: "first-run" });
  });
  it("lần trước thoát êm → bình thường", () => {
    const s = run(emptyState(), 0, { clean: true });
    expect(decideStartMode(s, 5 * MIN, "1.0.0")).toMatchObject({ mode: "normal", reason: "clean-exit" });
  });
  it("một lần chết sớm (chưa khỏe) → vẫn bình thường: có thể chỉ là bị giết; ba lần liên tiếp → chế độ an toàn", () => {
    let s = run(emptyState(), 0); // không khỏe, không thoát êm
    expect(decideStartMode(s, 10_000, "1.0.0")).toMatchObject({ mode: "normal", reason: "unclean-once" });
    s = run(run(s, 10_000), 20_000);
    expect(decideStartMode(s, 30_000, "1.0.0")).toMatchObject({ mode: "safe", reason: "crash-loop", crashes: 3 });
  });
  it("cờ còn sót nhưng đã chạy ổn lâu (rút điện, Task Manager) → bình thường, mặc định", () => {
    const s = run(emptyState(), 0, { healthy: true });
    expect(decideStartMode(s, 3_600_000, "1.0.0")).toMatchObject({ mode: "normal", reason: "unclean-late" });
  });
  it("strict: cờ còn sót là vào chế độ an toàn ngay, đúng chữ của kế hoạch", () => {
    const s = run(emptyState(), 0, { healthy: true });
    expect(decideStartMode(s, 3_600_000, "1.0.0", { ...P, strict: true })).toMatchObject({ mode: "safe", reason: "unclean-strict" });
  });
  it("lần trước là phiên bản khác bị đóng đột ngột (trình cài giết bản cũ) → bình thường, không tính sự cố", () => {
    const s = run(emptyState(), 0, { version: "1.0.0" });
    const v = decideStartMode(s, 10_000, "1.1.0");
    expect(v).toMatchObject({ mode: "normal", reason: "updated", crashes: 0 });
    // và không bị ghi vào lịch sử sự cố
    const n = beginRun(s, newRun("x", "1.1.0", 1, 10_000), v);
    expect(n.crashes).toEqual([]);
    // ngay cả ở chế độ strict, đổi phiên bản vẫn không phải sự cố
    expect(decideStartMode(s, 10_000, "1.1.0", { ...P, strict: true })).toMatchObject({ mode: "normal", reason: "updated" });
  });
  it("crash-loop: năm lần thoát bất thường trong 30 phút → an toàn dù mỗi lần đều đã khỏe; hai lần thì chưa", () => {
    let s = run(emptyState(), 0, { healthy: true });
    s = run(s, 5 * MIN, { healthy: true });
    expect(decideStartMode(s, 10 * MIN, "1.0.0")).toMatchObject({ mode: "normal", reason: "unclean-late", crashes: 2 });
    for (const t of [10, 15, 20]) s = run(s, t * MIN, { healthy: true });
    expect(decideStartMode(s, 25 * MIN, "1.0.0")).toMatchObject({ mode: "safe", reason: "crash-loop", crashes: 5 });
  });
  it("hai lần chết cách nhau hơn 30 phút không phải crash-loop", () => {
    let s = run(emptyState(), 0, { healthy: true });
    s = run(s, 45 * MIN, { healthy: true });
    expect(decideStartMode(s, 50 * MIN, "1.0.0")).toMatchObject({ mode: "normal", reason: "unclean-late", crashes: 1 });
  });
  it("thoát êm giữa hai lần chết → lịch sử sự cố được xóa", () => {
    let s = run(emptyState(), 0, { healthy: true });
    s = run(s, 2 * MIN, { healthy: true, clean: true });
    s = run(s, 4 * MIN, { healthy: true });
    expect(s.crashes).toEqual([]);                    // xóa khi thấy "clean-exit"
    expect(decideStartMode(s, 6 * MIN, "1.0.0")).toMatchObject({ mode: "normal", reason: "unclean-late", crashes: 1 });
  });
  it("không đếm đôi cùng một lần chết khi quyết định rồi bắt đầu", () => {
    const s = run(emptyState(), 0);
    const v = decideStartMode(s, 10_000, "1.0.0");
    expect(v.crashes).toBe(1);
    const n = beginRun(s, newRun("n", "1.0.0", 1, 10_000), v);
    expect(n.crashes).toEqual([0]);
    expect(decideStartMode({ ...n, current: { ...n.current!, clean: false } }, 20_000, "1.0.0").crashes).toBe(2); // lần "n" chết thật → 2
  });
  it("mốc tương lai (đồng hồ lùi) không tính vào cửa sổ", () => {
    expect(crashesInWindow([5000, 100], 1000, 10_000)).toBe(1);
  });
});

describe("markHealthy / markClean", () => {
  it("chỉ đổi đúng lần chạy (runId), không ghi đè dấu vết của tiến trình khác", () => {
    const s = run(emptyState(), 0);
    expect(markClean(s, "khác", 5)).toBe(s);
    expect(markHealthy(s, "khác")).toBe(s);
    expect(markClean(s, "r0", 5).current).toMatchObject({ clean: true, endedAt: 5 });
    expect(markHealthy(s, "r0").current?.healthy).toBe(true);
  });
  it("gọi lại không đổi gì", () => {
    const s = markClean(run(emptyState(), 0), "r0", 5);
    expect(markClean(s, "r0", 9)).toBe(s);
  });
});

describe("sanitizeRunState", () => {
  it("dữ liệu rác → trạng thái rỗng, không ném", () => {
    for (const bad of [null, 5, "x", [], { current: 5 }, { crashes: "a", safe: 3 }]) expect(sanitizeRunState(bad)).toEqual(emptyState());
  });
  it("lọc mốc không phải số, cắt độ dài, bỏ safe rỗng", () => {
    const s = sanitizeRunState({ current: { runId: "r", version: "1", pid: 5.7, startedAt: 9, healthy: 1, clean: true }, crashes: [1, "x", NaN, 3], safe: { disabled: [], restore: {} } });
    expect(s.current).toMatchObject({ runId: "r", pid: 5, healthy: false, clean: true });
    expect(s.crashes).toEqual([1, 3]);
    expect(s.safe).toBeUndefined();
  });
  it("khứ hồi dữ liệu hợp lệ", () => {
    const safe: SafeInfo = { since: 7, reason: "crash-loop", disabled: ["media", "calendar"], restore: { media: true, calendar: true } };
    const s: RunState = { v: 1, current: newRun("a", "1.2.3", 4, 5), crashes: [1, 2], safe };
    expect(sanitizeRunState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe("module trong chế độ an toàn", () => {
  const modules = { agents: true, media: true, calendar: false, updater: true, notes: true };
  it("tắt mọi module tùy chọn đang bật, giữ agents/updater, không đụng module vốn tắt", () => {
    const p = planSafeModules(modules, ["agents", "media", "calendar", "updater", "notes", "power", "schedule"]);
    expect(p.disabled).toEqual(["media", "notes", "power", "schedule"]);
    expect(p.next).toMatchObject({ agents: true, updater: true, media: false, notes: false, calendar: false, power: false, schedule: false });
    expect(SAFE_KEEP).toEqual(["agents", "updater"]);
  });
  it("không ghi vào đối tượng đầu vào", () => {
    const m = Object.freeze({ ...modules });
    expect(() => planSafeModules(m, ["power"])).not.toThrow();
  });
  it("reapplySafe tắt lại đúng danh sách bền", () => {
    const safe: SafeInfo = { since: 1, reason: "crash-loop", disabled: ["media"], restore: { media: true } };
    expect(reapplySafe({ media: true, notes: true }, safe)).toEqual({ media: false, notes: true });
  });
  it("tự bật lại từng module: bỏ khỏi danh sách; hết danh sách = thoát chế độ an toàn", () => {
    const safe: SafeInfo = { since: 1, reason: "unclean-early", disabled: ["media", "notes"], restore: { media: true, notes: true } };
    const r = enableOne(safe, { media: false, notes: false, agents: true }, "media");
    expect(r.modules.media).toBe(true);
    expect(r.safe?.disabled).toEqual(["notes"]);
    const r2 = enableOne(r.safe!, r.modules, "notes");
    expect(r2.safe).toBeUndefined();
    // module không bị tắt bởi chế độ an toàn → không đổi
    expect(enableOne(safe, { media: false }, "calendar")).toEqual({ modules: { media: false }, safe });
  });
  it("syncSafeWithModules: người dùng bật lại trong Cài đặt thì danh sách thu hẹp", () => {
    const safe: SafeInfo = { since: 1, reason: "unclean-early", disabled: ["media", "notes"], restore: { media: true, notes: true } };
    expect(syncSafeWithModules(safe, { media: false, notes: false })).toBe(safe);
    expect(syncSafeWithModules(safe, { media: true, notes: false })?.disabled).toEqual(["notes"]);
    expect(syncSafeWithModules(safe, { media: true, notes: true })).toBeUndefined();
  });
  it("exitSafe khôi phục đúng như cũ, không đụng module khác", () => {
    const safe: SafeInfo = { since: 1, reason: "crash-loop", disabled: ["media", "notes"], restore: { media: true, notes: true } };
    expect(exitSafe(safe, { media: false, notes: false, calendar: false, agents: true })).toEqual({ media: true, notes: true, calendar: false, agents: true });
  });
});

describe("chữ giải thích", () => {
  const info: SafeInfo = { since: 1, reason: "crash-loop", disabled: ["media", "zzz"], restore: { media: true, zzz: true } };
  it("vi và en đầy đủ, nêu số module + tên thân thiện, không có đường dẫn", () => {
    const v = safeNotice(info, true), e = safeNotice(info, false);
    expect(v.detail).toContain("2 module");
    expect(v.detail).toContain("Nhạc/Media");
    expect(e.detail).toContain("Media");
    expect(v.detail).toContain("không bị xóa");
    for (const n of [v, e]) { expect(Object.values(n).every((x) => x.length > 0)).toBe(true); expect(JSON.stringify(n)).not.toMatch(/[A-Z]:\\|\.agent-island/); }
  });
  it("module lạ → dùng id", () => { expect(moduleLabel("zzz", true)).toBe("zzz"); });
});
