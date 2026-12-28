// Trạng thái phiên Claude KHÔNG cần hook: theo sổ phiên (sessions/<pid>.json) và transcript, qua nhiều lượt.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HOOK_GRACE_MS, planLive, projectSlug, readLiveClaudeSessions, type LiveClaudeSession } from "../src/adapters/claude-live";
import { promptSummary } from "../src/adapters/hooks";
import { BUSY_STOP_GRACE_MS, TranscriptReader, turnHint, type TranscriptStats } from "../src/adapters/transcript";
import { buildBoard, type BoardSessionInput } from "../src/core/agent-board";
import { buildRoster } from "../src/core/agent-roster";
import { reduce } from "../src/core/reducer";
import type { AgentEvent, Session } from "../src/core/types";
import { SessionStore } from "../src/main/store";
import { makeBt } from "../src/renderer/agents/board/i18n";
import { statusLine } from "../src/renderer/agents/board/model";

const T0 = 1_700_000_000_000;
let dir: string;
let clock: number;
let store: SessionStore;
let added: Set<string>;
let turns: Record<string, TranscriptStats>;
let storePrompt: boolean;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-live-"));
  clock = T0;
  store = new SessionStore(join(dir, "sessions.json"));
  store.clock = { now: () => clock, mono: () => clock };
  store.pidAlive = () => true;
  added = new Set();
  turns = {};
  storePrompt = true;
});
afterEach(() => { store.flush(); rmSync(dir, { recursive: true, force: true }); });

const live = (over: Partial<LiveClaudeSession> = {}): LiveClaudeSession => ({ sessionId: "A", pid: 100, cwd: "d:\\Code\\p", source: "vscode", busy: false, transcriptPath: "A.jsonl", ...over });
/** Một lượt dò như app/discover.ts: đường transcript, sự kiện, tên việc còn thiếu, rồi tên phiên. Trả các sự kiện đã áp. */
function poll(...list: LiveClaudeSession[]): AgentEvent[] {
  const plan = planLive(list, store.all(), added, () => true, clock, new Map(), { turnOf: (s) => turns[s.sessionId] ?? null, storePrompt: () => storePrompt });
  for (const p of plan.paths) store.patch(p.id, { transcriptPath: p.transcriptPath });
  for (const e of plan.events) store.apply(e);
  for (const t of plan.tasks) store.patch(t.id, { taskTitle: t.taskTitle });
  for (const t of plan.titles) store.patch(t.id, { title: t.title });
  return plan.events;
}
const get = (id = "A") => store.get(id)!;
const idle = (at: number, over: Partial<LiveClaudeSession> = {}) => live({ idleSince: at, ...over });
const busy = (at: number, over: Partial<LiveClaudeSession> = {}) => live({ busy: true, busySince: at, openToolIds: [], ...over });
const typed = (at: number, text = "sửa lỗi đăng nhập"): TranscriptStats => ({ tokens: 0, prompt: { at, text } });

/** Mở phiên đang đứng chờ, rồi người dùng gõ một việc và island dò được sau ít giây. */
function startTurn(): number {
  poll(idle(clock));
  clock += 10_000;
  const at = clock;
  turns.A = typed(at);
  clock += HOOK_GRACE_MS + 300;
  poll(busy(at, { promptedAt: at }));
  return at;
}

describe("vòng đời không cần hook: rảnh → đang chạy → xong", () => {
  it("phiên thấy lúc rảnh rồi sổ báo bận: đang chạy, đúng tên việc và mốc bắt đầu", () => {
    const at = startTurn();
    expect([get().state, get().taskTitle, get().turnStartedAt]).toEqual(["running", "sửa lỗi đăng nhập", at]);
  });

  it("sổ báo nghỉ, transcript có lượt đã xong: xong, giữ tin cuối và câu hỏi tiếp", () => {
    const at = startTurn();
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock - 500, turnEndText: "Đã sửa xong. Bạn có muốn tôi commit không?" };
    const idleAt = clock;
    clock += HOOK_GRACE_MS + 300;
    poll(idle(idleAt, { promptedAt: at }));
    expect([get().state, get().doneAt !== undefined, get().followUp?.kind !== undefined]).toEqual(["done", true, true]);
    expect(get().timeline.at(-1)!.label).toContain("Đã sửa xong");
  });

  it("sổ báo nghỉ, transcript có dấu Esc: rảnh, không báo xong", () => {
    const at = startTurn();
    clock += 5000;
    turns.A = { ...typed(at), interruptedAt: clock - 200 };
    const idleAt = clock;
    clock += HOOK_GRACE_MS + 300;
    poll(idle(idleAt, { promptedAt: at }));
    expect([get().state, get().doneAt]).toEqual(["idle", undefined]);
  });

  it("lượt thứ hai: xong rồi bận lại thì đang chạy lại với việc mới", () => {
    const at = startTurn();
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock };
    clock += 2000;
    poll(idle(clock - 2000, { promptedAt: at }));
    expect(get().state).toBe("done");
    clock += 60_000;
    const at2 = clock;
    turns.A = typed(at2, "viết thêm test");
    clock += 1500;
    poll(busy(at2, { promptedAt: at2 }));
    expect([get().state, get().taskTitle, get().doneAt]).toEqual(["running", "viết thêm test", undefined]);
  });

  it("cả một lượt nằm giữa hai lần dò: xong", () => {
    poll(idle(clock));
    clock += 60_000;
    const at = clock - 20_000;
    turns.A = { ...typed(at), turnEndAt: at + 15_000, turnEndText: "Xong." };
    poll(idle(at + 15_100, { promptedAt: at }));
    expect([get().state, get().taskTitle, get().doneAt]).toEqual(["done", "sửa lỗi đăng nhập", at + 15_000]);
    expect(poll(idle(at + 15_100, { promptedAt: at }))).toEqual([]);
  });

  it("bận ngay lúc phát hiện mà chưa có transcript: đang chạy", () => {
    poll(busy(clock - 3000, { transcriptPath: undefined }));
    expect(get().state).toBe("running");
  });

  it("bận ngay lúc phát hiện: lấy tên việc từ transcript", () => {
    turns.A = typed(clock - 3000);
    poll(busy(clock - 3000));
    expect([get().state, get().taskTitle]).toEqual(["running", "sửa lỗi đăng nhập"]);
  });

  it("phát hiện lúc đang bận mà transcript đứng yên lâu: ghi tiếp là thành đang chạy", () => {
    const at = clock - 600_000;
    poll(busy(at, { transcriptMtime: at }));
    expect(get().state).toBe("idle");
    clock += 30_000;
    poll(busy(at, { transcriptMtime: clock - 1000 }));
    expect(get().state).toBe("running");
  });

  it("tắt lưu prompt: không lưu chữ, nhưng vẫn là việc mới của bạn (phiên ẩn hiện lại)", () => {
    storePrompt = false;
    poll(idle(clock));
    store.hide("A");
    clock += 10_000;
    const at = clock;
    turns.A = typed(at);
    clock += 1500;
    const [e] = poll(busy(at, { promptedAt: at }));
    expect([e!.synthetic, e!.message, get().hidden, get().state]).toEqual([undefined, "(prompt ẩn)", undefined, "running"]);
    expect(JSON.stringify(get())).not.toContain("đăng nhập");
  });

  it("không có prompt mới (tác vụ nền báo kết quả): chạy lại, giữ tên việc cũ, phiên ẩn vẫn ẩn", () => {
    const at = startTurn();
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock };
    clock += 2000;
    poll(idle(clock - 2000, { promptedAt: at }));
    store.hide("A");
    clock += 60_000;
    const at2 = clock;
    turns.A = { ...typed(at), noticeAt: at2 - 100 };
    clock += 1500;
    const [e] = poll(busy(at2, { promptedAt: at }));
    expect([e!.synthetic, get().state, get().taskTitle, get().hidden]).toEqual([true, "running", "sửa lỗi đăng nhập", true]);
  });

  it("bận thoáng qua mà transcript không có việc gì (/compact, lệnh cục bộ): vẫn là xong", () => {
    const at = startTurn();
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock };
    clock += 2000;
    poll(idle(clock - 2000, { promptedAt: at }));
    clock += 60_000;
    const at2 = clock;
    clock += 1500;
    expect(poll(busy(at2, { promptedAt: at2 }))).toEqual([]);
    clock += 60_000;
    expect(poll(idle(clock - 2000, { promptedAt: at2 }))).toEqual([]);
    expect(get().state).toBe("done");
  });

  it("chưa qua khoảng chờ hook: chưa dựng sự kiện", () => {
    poll(idle(clock));
    clock += 10_000;
    turns.A = typed(clock);
    expect(poll(busy(clock, { promptedAt: clock }))).toEqual([]);
  });

  it("hook đã báo rồi (prompt, Stop): sổ không thêm gì nữa", () => {
    poll(idle(clock));
    clock += 10_000;
    const at = clock;
    turns.A = typed(at);
    store.apply({ sessionId: "A", type: "prompt", ts: at + 100, source: "vscode", message: "từ hook", host: {} });
    clock += 1500;
    expect(poll(busy(at, { promptedAt: at }))).toEqual([]);
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock - 100 };
    store.apply({ sessionId: "A", type: "turn_stop", ts: clock, source: "vscode", host: {} });
    expect(poll(busy(at, { promptedAt: at }))).toEqual([]); // sổ còn báo bận một lúc
    clock += 2000;
    expect(poll(idle(clock - 1500, { promptedAt: at }))).toEqual([]);
    expect(get().state).toBe("done");
  });

  it("hook tới muộn sau khi sổ đã dựng lượt: không nhân đôi dòng prompt / xong", () => {
    const at = startTurn();
    store.apply({ sessionId: "A", type: "prompt", ts: at + 900, source: "vscode", message: "từ hook", host: {} });
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock - 100 };
    clock += 1500;
    poll(idle(clock - 1500, { promptedAt: at }));
    const end = get().doneAt!;
    store.apply({ sessionId: "A", type: "turn_stop", ts: end + 1200, source: "vscode", host: {} });
    expect(get().timeline.map((t) => t.kind)).toEqual(["prompt", "stop"]);
    expect([get().state, get().taskTitle]).toEqual(["done", "từ hook"]);
  });

  it("trạng thái sổ lạ (không phải busy/idle): không coi là nghỉ", () => {
    const at = startTurn();
    clock += 120_000;
    turns.A = { ...typed(at), turnEndAt: clock - 60_000 };
    expect(poll(live({ other: true, promptedAt: at }))).toEqual([]);
    expect(get().state).toBe("running");
  });

  it("còn agent phụ / việc nền mở: sổ báo nghỉ cũng chưa kết lượt", () => {
    const at = startTurn();
    store.apply({ sessionId: "A", type: "subagent_start", ts: at + 2000, source: "vscode", agentId: "g1" });
    clock += 60_000;
    turns.A = { ...typed(at), turnEndAt: clock - 100 };
    clock += 2000;
    expect(poll(idle(clock - 2000, { promptedAt: at }))).toEqual([]);
  });
});

describe("gõ việc mới lúc phiên còn ghi 'đang chạy' (sổ vẫn bận, mốc bận không đổi)", () => {
  const rows = () => get().timeline.map((t) => t.kind);

  it("việc nền giữ sổ bận, người dùng gõ tiếp: đổi tên việc và mốc bắt đầu, đúng một lần", () => {
    const at = startTurn();
    clock += 60_000;
    const at2 = clock;
    turns.A = typed(at2, "viết thêm test");
    clock += 1500;
    poll(busy(at, { promptedAt: at2 }));
    expect([get().state, get().taskTitle, get().turnStartedAt]).toEqual(["running", "viết thêm test", at2]);
    expect(poll(busy(at, { promptedAt: at2 }))).toEqual([]);
    clock += 30_000;
    turns.A = { ...typed(at2, "viết thêm test"), turnEndAt: clock - 100 };
    const end = clock - 100;
    clock += 2000;
    poll(idle(clock - 2000, { promptedAt: at2 }));
    expect([get().state, get().doneAt]).toEqual(["done", end]);
    expect(rows()).toEqual(["prompt", "prompt", "stop"]);
  });

  it("lượt sau nằm trọn giữa hai lần dò khi còn ghi 'đang chạy': xong, đúng việc mới", () => {
    startTurn();
    clock += 60_000;
    const at2 = clock - 20_000;
    turns.A = { ...typed(at2, "viết thêm test"), turnEndAt: at2 + 15_000 };
    poll(idle(at2 + 15_100, { promptedAt: at2 }));
    expect([get().state, get().taskTitle, get().turnStartedAt, get().doneAt]).toEqual(["done", "viết thêm test", at2, at2 + 15_000]);
  });

  it("chưa qua khoảng chờ hook: chưa dựng; phiên có hook thật: không bao giờ dựng", () => {
    const at = startTurn();
    clock += 60_000;
    turns.A = typed(clock, "việc hai");
    expect(poll(busy(at, { promptedAt: clock }))).toEqual([]);
    store.apply({ sessionId: "A", type: "prompt", ts: clock + 100, source: "vscode", message: "từ hook", host: {} });
    clock += 20_000;
    turns.A = typed(clock - 2000, "việc ba");
    expect(poll(busy(at, { promptedAt: clock - 2000 }))).toEqual([]);
  });

  it("tắt lưu prompt: việc mới vẫn tính, không lưu chữ", () => {
    storePrompt = false;
    const at = startTurn();
    clock += 60_000;
    const at2 = clock;
    turns.A = typed(at2, "viết thêm test");
    clock += 1500;
    poll(busy(at, { promptedAt: at2 }));
    expect([get().turnStartedAt, get().taskTitle]).toEqual([at2, "(prompt ẩn)"]);
    expect(JSON.stringify(get())).not.toContain("viết thêm");
  });

  it("sổ bận từ thông báo nền, prompt gõ muộn hơn mốc bận: chỉ một dòng prompt", () => {
    const at = startTurn();
    clock += 30_000;
    turns.A = { ...typed(at), turnEndAt: clock };
    clock += 2000;
    poll(idle(clock - 2000, { promptedAt: at }));
    clock += 60_000;
    const since = clock;
    clock += 30_000;
    const at2 = clock - 2000;
    turns.A = typed(at2, "viết thêm test");
    poll(busy(since, { promptedAt: at2 }));
    clock += 20_000;
    expect(poll(busy(since, { promptedAt: at2 }))).toEqual([]);
    expect([get().taskTitle, rows()]).toEqual(["viết thêm test", ["prompt", "stop", "prompt"]]);
  });
});

describe("phiên đang thiếu tên việc: lấy từ transcript khi đọc được", () => {
  it("bận lúc chưa có transcript (hoặc transcript lớn đọc chưa hết): có prompt là điền, không dựng lượt mới", () => {
    poll(busy(clock - 3000, { transcriptPath: undefined }));
    const started = get().turnStartedAt;
    expect(get().taskTitle).toBeUndefined();
    clock += 5000;
    turns.A = typed(clock - 8000);
    expect(poll(busy(clock - 8000))).toEqual([]);
    expect([get().state, get().taskTitle, get().turnStartedAt]).toEqual(["running", "sửa lỗi đăng nhập", started]);
  });

  it("phiên thấy lần đầu sau khi đã trả lời: có tên việc, không báo xong", () => {
    turns.A = { ...typed(clock - 60_000), turnEndAt: clock - 30_000 };
    const events = poll(idle(clock - 30_000, { promptedAt: clock - 60_000 }));
    expect(events.map((e) => e.type)).toEqual(["session_start"]);
    expect([get().state, get().taskTitle, get().doneAt]).toEqual(["idle", "sửa lỗi đăng nhập", undefined]);
    clock += 20_000;
    expect(poll(idle(clock - 50_000, { promptedAt: clock - 80_000 }))).toEqual([]);
  });

  it("phiên đã có trong kho mà thiếu tên việc: lượt dò sau điền; tắt lưu prompt thì chỉ ghi 'ẩn'", () => {
    storePrompt = false;
    poll(idle(clock, { transcriptPath: undefined }));
    expect(get().taskTitle).toBeUndefined();
    turns.A = typed(clock - 60_000);
    clock += 1000;
    poll(idle(clock - 1000));
    expect(get().taskTitle).toBe("(prompt ẩn)");
    expect(JSON.stringify(get())).not.toContain("đăng nhập");
  });

  it("bảng Agent: phiên rảnh đã từng được giao việc không ghi 'chưa giao việc'", () => {
    const head = (lang: "vi" | "en") => {
      const s = { ...get(), displayName: "p" } as unknown as BoardSessionInput;
      const item = buildBoard([s], buildRoster([s] as never, [], clock + 60_000), clock + 60_000).items[0]!;
      expect(item.status).toBe("idle");
      return statusLine(item, makeBt(lang)).head;
    };
    poll(idle(clock));
    expect([head("vi"), head("en")]).toEqual(["Sẵn sàng · chưa giao việc", "Ready · no task yet"]);
    turns.A = typed(clock - 60_000);
    poll(idle(clock));
    expect([head("vi"), head("en")]).toEqual(["Sẵn sàng", "Ready"]);
  });
});

describe("công cụ đang chạy khi không có hook", () => {
  it("công cụ còn mở thành mục đang làm; xong thì đóng; công cụ kế tiếp hiện tiếp", () => {
    const at = startTurn();
    clock += 5000;
    poll(busy(at, { promptedAt: at, pendingTool: { id: "t1", name: "Bash", summary: "npm test" }, openToolIds: ["t1"] }));
    expect(get().currentAction).toBe("Bash: npm test");
    clock += 5000;
    poll(busy(at, { promptedAt: at, pendingTool: { id: "t2", name: "Read", summary: "src/a.ts" }, openToolIds: ["t2"] }));
    expect(get().timeline.filter((t) => t.kind === "tool").map((t) => [t.toolUseId, t.open])).toEqual([["t1", false], ["t2", true]]);
    expect(get().currentAction).toBe("Read: src/a.ts");
    clock += 5000;
    expect(poll(busy(at, { promptedAt: at, pendingTool: { id: "t2", name: "Read" }, openToolIds: ["t2"] }))).toEqual([]);
  });

  it("câu hỏi đang chờ (AskUserQuestion): cần bạn; trả lời xong thì chạy tiếp", () => {
    const at = startTurn();
    clock += 5000;
    poll(busy(at, { promptedAt: at, pendingTool: { id: "q1", name: "AskUserQuestion" }, openToolIds: ["q1"] }));
    expect([get().state, get().waitingReason]).toEqual(["waiting", "question"]);
    clock += 5000;
    poll(busy(at, { promptedAt: at, openToolIds: [] }));
    expect(get().state).toBe("running");
  });

  it("phiên có hook thật: sổ không đụng vào công cụ", () => {
    const at = startTurn();
    store.apply({ sessionId: "A", type: "tool_start", ts: clock, source: "vscode", toolName: "Bash", toolUseId: "h1", host: {} });
    clock += 5000;
    expect(poll(busy(at, { promptedAt: at, pendingTool: { id: "t9", name: "Read" }, openToolIds: ["t9"] }))).toEqual([]);
  });
});

describe("sổ còn báo bận", () => {
  it("không bị coi là im lặng dù transcript đứng yên quá 2 phút; hết bận thì theo luật cũ", () => {
    startTurn();
    store.busy = new Set(["A"]);
    clock += 300_000;
    store.sweep(clock);
    expect(get().state).toBe("running");
    store.busy = new Set();
    store.sweep(clock);
    expect(get().state).toBe("stale");
    store.busy = new Set(["A"]);
    store.sweep(clock);
    expect(get().state).toBe("running");
  });

  it("sổ bận mãi (lệnh nền như dev server) mà transcript và agent phụ im đủ lâu: vẫn kết 'xong'", () => {
    const s: Session = reduce(undefined, { sessionId: "A", type: "prompt", ts: T0, source: "vscode" });
    const t = { tokens: 0, turnEndAt: T0 + 9000 };
    const quietFrom = T0 + 9000;
    expect(turnHint(s, t, quietFrom + BUSY_STOP_GRACE_MS - 1, true, quietFrom)).toBeNull();
    expect(turnHint(s, t, quietFrom + BUSY_STOP_GRACE_MS, true, quietFrom)).toMatchObject({ type: "turn_stop" });
    // Agent phụ / workflow vừa ghi thêm: còn đang làm.
    expect(turnHint(s, t, quietFrom + BUSY_STOP_GRACE_MS, true, quietFrom + 60_000)).toBeNull();
    // Hook đang báo một agent phụ chưa xong, hoặc một việc nền còn sống: chưa kết.
    const sub: Session = { ...s, subagents: [{ id: "a1", type: "x", startedAt: T0 } as Session["subagents"][number]] };
    expect(turnHint(sub, t, quietFrom + BUSY_STOP_GRACE_MS, true, quietFrom)).toBeNull();
    const bg: Session = { ...s, background: [{ id: "b1" } as NonNullable<Session["background"]>[number]] };
    expect(turnHint(bg, t, quietFrom + BUSY_STOP_GRACE_MS, true, quietFrom)).toBeNull();
  });

  it("turnHint không kết 'xong' khi sổ còn báo bận (agent phụ / workflow nền); Esc thì vẫn nhận", () => {
    let s: Session = reduce(undefined, { sessionId: "A", type: "prompt", ts: T0, source: "vscode" });
    const t = { tokens: 0, turnEndAt: T0 + 9000 };
    expect(turnHint(s, t, T0 + 100_000, true)).toBeNull();
    expect(turnHint(s, t, T0 + 100_000)).toMatchObject({ type: "turn_stop" });
    expect(turnHint(s, { tokens: 0, interruptedAt: T0 + 9000 }, T0 + 100_000, true)).toMatchObject({ type: "interrupt" });
  });
});

describe("đường transcript và tên phiên bắt được muộn", () => {
  it("lúc đăng ký chưa có tệp, lượt sau có: phiên nhận đường transcript", () => {
    poll(idle(clock, { transcriptPath: undefined }));
    expect(get().transcriptPath).toBeUndefined();
    clock += 1000;
    poll(idle(clock - 1000));
    expect(get().transcriptPath).toBe("A.jsonl");
  });

  it("tên trong sổ đổi thì theo; tên tự đặt từ thư mục không đè tên đang có; tên trong transcript thắng", () => {
    poll(idle(clock, { name: "p-e6", derivedName: true }));
    expect(get().title).toBe("p-e6");
    poll(idle(clock, { name: "chào bạn" }));
    expect(get().title).toBe("chào bạn");
    poll(idle(clock, { name: "p-e7", derivedName: true }));
    expect(get().title).toBe("chào bạn");
    turns.A = { tokens: 0, title: "Tên trong transcript" };
    store.patch("A", { title: "Tên trong transcript" });
    poll(idle(clock, { name: "tên khác" }));
    expect(get().title).toBe("Tên trong transcript");
  });
});

describe("đọc sổ phiên", () => {
  const registry = (over: Record<string, unknown>) => {
    mkdirSync(join(dir, "sessions"), { recursive: true });
    writeFileSync(join(dir, "sessions", "7.json"), JSON.stringify({ pid: 7, sessionId: "s-7", cwd: "d:\\Code\\p7", kind: "interactive", entrypoint: "cli", ...over }));
  };
  const read = () => readLiveClaudeSessions(dir, () => true)[0]!;

  it("mốc bận, mốc gõ prompt, tên tự đặt, trạng thái lạ", () => {
    registry({ status: "busy", statusUpdatedAt: 5, promptedAt: 4, name: "p7-ab", nameSource: "derived" });
    expect(read()).toMatchObject({ busy: true, busySince: 5, promptedAt: 4, derivedName: true });
    expect([read().idleSince, read().other]).toEqual([undefined, undefined]);
    registry({ status: "waiting", statusUpdatedAt: 6 });
    expect([read().busy, read().other, read().idleSince, read().busySince]).toEqual([false, true, undefined, undefined]);
  });

  it("transcript nằm ở thư mục dự án đặt tên khác projectSlug (đường quá dài bị cắt): vẫn tìm ra", () => {
    registry({ status: "idle" });
    const other = join(dir, "projects", `${projectSlug("d:\\Code\\p7").slice(0, 4)}-cat-ngan`);
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "s-7.jsonl"), "{}\n");
    expect(read().transcriptPath).toBe(join(other, "s-7.jsonl"));
  });

  it("phiên bận: công cụ còn mở kèm tóm tắt và danh sách mã đang mở", () => {
    registry({ status: "busy" });
    const project = join(dir, "projects", projectSlug("d:\\Code\\p7"));
    mkdirSync(project, { recursive: true });
    const use = (id: string, command: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
    writeFileSync(join(project, "s-7.jsonl"), `${use("a", "ls")}\n${use("b", "npm test")}\n`);
    utimesSync(join(project, "s-7.jsonl"), T0 / 1000, T0 / 1000);
    expect(read()).toMatchObject({ pendingTool: { id: "b", name: "Bash", summary: "npm test" }, openToolIds: ["a", "b"] });
  });
});

describe("TranscriptReader: prompt của người dùng", () => {
  const iso = (t: number) => new Date(t).toISOString();
  const user = (at: number, content: unknown, extra: object = {}) => JSON.stringify({ type: "user", timestamp: iso(at), message: { role: "user", content }, ...extra }) + "\n";
  const human = { origin: { kind: "human" } };
  const reply = (at: number, stop: string) => JSON.stringify({ type: "assistant", timestamp: iso(at), message: { id: `m${at}`, role: "assistant", stop_reason: stop, content: [{ type: "text", text: "trả lời" }], usage: { input_tokens: 1, output_tokens: 1 } } }) + "\n";
  const read = (text: string) => { const f = join(dir, "t.jsonl"); writeFileSync(f, text); return new TranscriptReader().read(f)!; };

  it("lấy chữ người dùng gõ, bỏ khối do IDE/hệ thống chèn", () => {
    const content = [{ type: "text", text: "<ide_opened_file>mở tệp x</ide_opened_file>" }, { type: "text", text: "<system-reminder>nhắc</system-reminder>" }, { type: "text", text: "đổi tên biến" }];
    expect(read(user(T0, content, human)).prompt).toEqual({ at: T0, text: "đổi tên biến" });
  });

  it("không lấy kết quả công cụ, tin meta, nhánh phụ, lệnh gạch chéo, thông báo tác vụ nền", () => {
    const noise = user(T0 + 1, [{ type: "tool_result", tool_use_id: "a", content: "kết quả" }])
      + user(T0 + 2, "chỉ dẫn chèn thêm", { isMeta: true })
      + user(T0 + 3, "việc của agent phụ", { isSidechain: true })
      + user(T0 + 4, "<command-name>/compact</command-name>")
      + user(T0 + 5, "<local-command-stdout>ok</local-command-stdout>")
      + user(T0 + 6, "tóm tắt cũ", { isCompactSummary: true })
      + user(T0 + 7, "<task-notification>xong</task-notification>", { origin: { kind: "task-notification" } });
    const t = read(user(T0, "việc thật", human) + noise);
    expect(t.prompt).toEqual({ at: T0, text: "việc thật" });
    expect(t.noticeAt).toBe(T0 + 7);
  });

  it("chữ dán vào (<pasted_content id=…>): ưu tiên câu người dùng gõ, không lộ thẻ", () => {
    // Claude Code đóng khối bằng thẻ đóng CÓ thuộc tính; khối dán dài hơn mức cắt prompt.
    const block = (body: string) => `<pasted_content id="ab12">\n${body}\n</pasted_content id="ab12">`;
    expect(read(user(T0, `${block("nhật ký giả\n".repeat(300))}\n\nsửa giúp mình`, human)).prompt!.text).toBe("sửa giúp mình");
    expect(read(user(T0, block("nội dung dán"), human)).prompt!.text).toBe("nội dung dán");
    // Đường hook dùng cùng phép bỏ thẻ.
    expect(promptSummary(`xem lỗi này ${block("abc")}`)).toBe("xem lỗi này");
    expect(promptSummary(block("abc"))).toBe("abc");
  });

  it("prompt mới làm dấu 'đã xong' của lượt trước hết hiệu lực; trả lời của agent được ghi mốc", () => {
    const first = user(T0, "một", human) + reply(T0 + 10, "end_turn");
    expect(read(first)).toMatchObject({ turnEndAt: T0 + 10, replyAt: T0 + 10 });
    expect(read(first + user(T0 + 20, "hai", human)).turnEndAt).toBeUndefined();
  });
});
