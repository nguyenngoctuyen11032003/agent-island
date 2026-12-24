// Dịch trạng thái phiên agent / việc của trợ lý / điều khiển máy / thẻ xác nhận trong chat / hạn mức thành âm báo (core/cue-events.ts).
import { describe, expect, it } from "vitest";
import { createCueWatch, sessionCue } from "../../src/core/cue-events";
import type { CueRequest } from "../../src/core/cue-center";
import { reduce } from "../../src/core/reducer";
import type { AgentEvent, Session } from "../../src/core/types";

const T = 10_000_000;
const ev = (type: AgentEvent["type"], ts: number, x: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "a", type, ts, source: "cli", cwd: "C:\\w\\demo", ...x });
const run = (...list: AgentEvent[]): Session => list.reduce<Session | undefined>((s, e) => reduce(s, e), undefined)!;
const opts = (now: number) => ({ now, doneMinMs: 15_000 });

describe("phiên agent", () => {
  const working = run(ev("prompt", T, { message: "việc" }));
  it("chuyển sang chờ bạn: cần bạn, có nhắc lại", () => {
    const s = reduce(working, ev("notification", T + 5_000, { notificationType: "permission_prompt", message: "Xin quyền: Bash" }));
    expect(sessionCue(working, s, opts(T + 5_000))).toEqual({ cue: "need", key: `need:a:${T + 5_000}`, remind: true });
    expect(sessionCue(s, s, opts(T + 6_000))).toBeUndefined(); // không đổi gì: không kêu lại
  });
  it("xong sau việc đủ dài: âm xong; việc quá ngắn: im", () => {
    const long = reduce(working, ev("turn_stop", T + 60_000));
    expect(sessionCue(working, long, opts(T + 60_000))).toEqual({ cue: "done", key: `done:a:${T + 60_000}` });
    const short = reduce(working, ev("turn_stop", T + 3_000));
    expect(sessionCue(working, short, opts(T + 3_000))).toBeUndefined();
  });
  it("xong mà đang hỏi bạn: cần bạn (một lần, không nhắc); lượt lỗi: âm lỗi dù việc ngắn", () => {
    const ask = reduce(working, ev("turn_stop", T + 3_000, { followUp: { kind: "question", excerpt: "Chạy test chứ?" } }));
    expect(sessionCue(working, ask, opts(T + 3_000))).toEqual({ cue: "need", key: `need:a:ask:${T + 3_000}`, remind: false });
    const bad = reduce(working, ev("turn_stop", T + 3_000, { ok: false, message: "API error" }));
    expect(sessionCue(working, bad, opts(T + 3_000))).toEqual({ cue: "error", key: `error:a:${T + 3_000}` });
  });
  it("tiến trình chết giữa chừng: âm dừng; bạn tự đóng phiên hoặc nhấn Esc: im", () => {
    const died = { ...working, state: "ended" as const, endedAt: T + 30_000, endedBy: "probe" as const };
    expect(sessionCue(working, died, opts(T + 30_000))).toEqual({ cue: "stopped", key: `stopped:a:${T + 30_000}` });
    expect(sessionCue(working, reduce(working, ev("session_end", T + 30_000)), opts(T + 30_000))).toBeUndefined();
    expect(sessionCue(working, reduce(working, ev("interrupt", T + 30_000)), opts(T + 30_000))).toBeUndefined();
  });
  it("mở app: trạng thái cũ không kêu", () => {
    const waiting = run(ev("notification", T, { notificationType: "agent_needs_input", message: "?" }));
    expect(sessionCue(undefined, waiting, opts(T + 3_600_000))).toBeUndefined();
    expect(sessionCue(undefined, run(ev("turn_stop", T)), opts(T))).toBeUndefined(); // thấy lần đầu đã "xong": không phải tin mới
    const done = reduce(working, ev("turn_stop", T + 60_000));
    expect(sessionCue(working, done, opts(T + 3_600_000))).toBeUndefined(); // đọc lại từ spool sau một tiếng
    expect(sessionCue(done, done, opts(T + 61_000))).toBeUndefined();
  });
  it("chờ bạn ngay từ sự kiện đầu (hook vừa cài) vẫn được báo", () => {
    const waiting = run(ev("notification", T, { notificationType: "agent_needs_input", message: "?" }));
    expect(sessionCue(undefined, waiting, opts(T + 1_000))?.cue).toBe("need");
  });
  it("máy từ xa chạy đồng hồ chậm vài phút: lượt vừa xong vẫn có tiếng", () => {
    const remote = { ...working, envLabel: "WSL" };
    const done = reduce(remote, ev("turn_stop", T + 60_000));
    expect(sessionCue(remote, done, opts(T + 60_000 + 5 * 60_000))?.cue).toBe("done");
    expect(sessionCue(undefined, done, opts(T + 60_000 + 5 * 60_000))).toBeUndefined();
  });
  it("đã hoãn vì agent phụ còn chạy: báo khi chúng xong dù trạng thái phiên không đổi nữa", () => {
    const done = reduce(working, ev("turn_stop", T + 60_000));
    expect(sessionCue(done, done, { ...opts(T + 90_000), released: true })).toEqual({ cue: "done", key: `done:a:${T + 60_000}` });
  });
});

function watchRig() {
  const raised: CueRequest[] = [], settled: string[] = [], later: Array<() => void> = [];
  const st = { now: T, actions: new Map<string, string>() };
  const watch = createCueWatch(
    { raise: (r) => raised.push(r), settle: (k) => settled.push(k) },
    { now: () => st.now, later: (fn) => later.push(fn), doneMinMs: () => 15_000, actionState: (c, m, i) => st.actions.get(`${c}/${m}/${i}`), usageWarn: () => true },
  );
  const flush = () => { for (const f of later.splice(0)) f(); };
  return { st, watch, raised, settled, flush };
}

describe("việc của trợ lý (chế độ làm việc)", () => {
  const view = (state: string, items: unknown[] = [], extra: Record<string, unknown> = {}) => ({ id: "r1", state, items, ...extra }) as never;
  const perm = (permId: number, state = "pending") => ({ id: permId, k: "perm", permId, state, tool: "Bash", summary: "", danger: false });
  it("thẻ duyệt đang chờ: cần bạn; duyệt xong thì ngừng", () => {
    const { watch, raised, settled } = watchRig();
    watch.work(view("running"));
    watch.work(view("waiting", [perm(7)]));
    expect(raised.map((r) => [r.cue, r.key, r.remind])).toEqual([["need", "need:work:r1:7", true]]);
    expect(raised[0]!.pending!()).toBe(true);
    watch.work(view("running", [perm(7, "allowed")]));
    expect(settled).toContain("need:work:r1:7");
    expect(raised[0]!.pending!()).toBe(false);
  });
  it("xong việc dài: âm xong một lần; việc ngắn: im", () => {
    const a = watchRig();
    a.watch.work(view("running")); a.st.now += 40_000; a.watch.work(view("followup")); a.watch.work(view("followup"));
    expect(a.raised.map((r) => r.cue)).toEqual(["done"]);
    const b = watchRig();
    b.watch.work(view("running")); b.st.now += 2_000; b.watch.work(view("done"));
    expect(b.raised).toEqual([]);
  });
  it("lỗi: âm lỗi; chạm giới hạn: âm dừng; bạn tự dừng: im", () => {
    const e = watchRig(); e.watch.work(view("error"));
    expect(e.raised.map((r) => r.cue)).toEqual(["error"]);
    const cap = watchRig(); cap.watch.work(view("running")); cap.watch.work(view("stopped", [], { stopReason: "steps" }));
    expect(cap.raised.map((r) => r.cue)).toEqual(["stopped"]);
    const me = watchRig(); me.watch.work(view("running")); me.watch.work(view("stopped", [], { stopReason: "user" }));
    expect(me.raised).toEqual([]);
  });
});

describe("điều khiển máy", () => {
  const status = (prompt: string | null, lastStop: { reason: string; at: number } | null = null) => ({ prompt: prompt ? { id: prompt } : null, lastStop }) as never;
  it("thẻ chờ trả lời: cần bạn; trả lời xong thì ngừng", () => {
    const { watch, raised, settled } = watchRig();
    watch.cu(status("p1")); watch.cu(status("p1"));
    expect(raised.map((r) => [r.cue, r.key])).toEqual([["need", "need:cu:p1"]]);
    watch.cu(status(null));
    expect(settled).toEqual(["need:cu:p1"]);
  });
  it("phiên tự dừng vì lỗi hoặc màn hình bảo mật thì có âm; bạn tự dừng thì không", () => {
    const { watch, raised, st } = watchRig();
    watch.cu(status(null, { reason: "user", at: st.now }));
    st.now += 10_000; watch.cu(status(null, { reason: "helper-died", at: st.now }));
    st.now += 10_000; watch.cu(status(null, { reason: "secure-desktop", at: st.now }));
    expect(raised.map((r) => r.cue)).toEqual(["error", "stopped"]);
  });
});

describe("thẻ xác nhận trong chat", () => {
  const done = (n: number, type = "open") => ({ type: "done", convId: "c", msgId: "m", actions: Array.from({ length: n }, () => ({ state: "pending", action: { type } })) });
  it("chỉ kêu khi thẻ vẫn còn chờ (thẻ tự chạy thì im), và ngừng khi bạn bấm", () => {
    const { watch, raised, settled, flush, st } = watchRig();
    st.actions.set("c/m/0", "done"); st.actions.set("c/m/1", "pending");
    watch.chat(done(2));
    expect(raised).toEqual([]);
    flush();
    expect(raised.map((r) => [r.cue, r.key, r.remind])).toEqual([["need", "need:chat:m:1", true]]);
    st.actions.set("c/m/1", "dismissed");
    expect(raised[0]!.pending!()).toBe(false);
    watch.chat({ type: "action", convId: "c", msgId: "m", index: 1, state: "dismissed" });
    expect(settled).toContain("need:chat:m:1");
  });
  it("thẻ “ghi nhớ” không phải việc đang chờ bạn", () => {
    const { watch, raised, flush, st } = watchRig();
    st.actions.set("c/m/0", "pending");
    watch.chat(done(1, "remember")); flush();
    expect(raised).toEqual([]);
  });
});

describe("hạn mức sắp hết", () => {
  const usage = (used: number, resetsAt = 1) => [{ agent: "claude", updated: T, windows: [{ minutes: 300, used, resetsAt }] }];
  it("kêu khi VƯỢT mốc 80% và 95%, không kêu cho số đã cao sẵn lúc mở app", () => {
    const { watch, raised } = watchRig();
    watch.usage(usage(85)); // lần đọc đầu: trạng thái cũ
    watch.usage(usage(86));
    expect(raised).toEqual([]);
    watch.usage(usage(96)); watch.usage(usage(97));
    expect(raised.map((r) => r.cue)).toEqual(["limit"]);
    watch.usage(usage(5, 2)); watch.usage(usage(81, 2));
    expect(raised).toHaveLength(2);
  });
});
