// Kho phiên + hàng đợi quyền: phiên còn yêu cầu quyền chưa trả lời LUÔN "Cần bạn"; trả lời xong (ở đâu cũng vậy) thì hết ngay.
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { linkPermissionWaits } from "../../src/main/perm-wait";
import { PermissionBroker } from "../../src/main/permissions";
import { SessionStore } from "../../src/main/store";
import { stalePermsFor } from "../../src/core/notify-class";
import type { AgentEvent, Session } from "../../src/core/types";

class Res extends EventEmitter { body = ""; writableEnded = false; destroyed = false; writeHead() { return this; } end(b = "") { this.body = b; this.writableEnded = true; } close() { this.destroyed = true; this.emit("close"); } }
const NOW = Date.now() - 600_000;
const ev = (type: AgentEvent["type"], dt: number, x: Partial<AgentEvent> = {}): AgentEvent => ({ sessionId: "s1", type, ts: NOW + dt, source: "cli", cwd: "C:\\w\\demo", ...x });

let dir = "", store: SessionStore, broker: PermissionBroker, mono = 0;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sau-"));
  store = new SessionStore(join(dir, "s.json"));
  broker = new PermissionBroker({ mono: () => mono });
  linkPermissionWaits(store, broker);
  // như app/notices.ts: sự kiện chứng tỏ đã trả lời ở terminal thì gỡ thẻ
});
afterEach(() => { store.flush(); rmSync(dir, { recursive: true, force: true }); });
const apply = (e: AgentEvent) => { store.apply(e); for (const id of stalePermsFor(e, broker.list())) broker.release(id); };
/** Đúng đường của index.ts: thông báo tổng hợp rồi mới giữ yêu cầu. */
const ask = (dt: number, tool: string, agentId?: string, envLabel?: string) => {
  apply(ev("notification", dt, { notificationType: "permission_prompt", agentKnown: true, message: `Xin quyền: ${tool}`, ...(agentId ? { agentId } : {}) }));
  const res = new Res();
  const req = broker.add("s1", { tool_name: tool, tool_input: { command: "npm test" }, ...(agentId ? { agent_id: agentId } : {}) }, res as unknown as ServerResponse, "claude", envLabel ? { envLabel } : {});
  req.createdAt = NOW + dt; // cùng đồng hồ với chuỗi sự kiện của test
  return { req, res };
};
const s = () => store.get("s1") as Session;

describe("yêu cầu quyền còn trong hàng đợi thì phiên không rời 'Cần bạn'", () => {
  it("công cụ song song của CÙNG agent bắt đầu sau đó không làm mất thẻ", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "b" }));
    const a = ask(20, "Bash");
    const since = s().waitingSince;
    apply(ev("tool_start", 60, { toolName: "Read", toolUseId: "r" }));
    expect(s()).toMatchObject({ state: "waiting", waitingReason: "permission", waitingMessage: "Xin quyền: Bash", waitingSince: since });
    apply(ev("tool_end", 70, { toolName: "Read", toolUseId: "r", ok: true }));
    expect(s().state).toBe("waiting");
    broker.decide(a.req.id, "allow");
    expect(s().state).toBe("running");
  });
  it("tác vụ nền báo kết quả (prompt do hệ thống chèn) và Stop của agent chính khi agent phụ còn xin quyền", () => {
    apply(ev("prompt", 0)); apply(ev("subagent_start", 5, { agentId: "a" }));
    const a = ask(20, "Bash", "a");
    apply(ev("prompt", 60, { synthetic: true, message: "Tác vụ nền báo kết quả" }));
    expect(s().state).toBe("waiting");
    apply(ev("turn_stop", 90));
    expect(s()).toMatchObject({ state: "waiting", waitingAgentId: "a" });
    expect(broker.list()).toHaveLength(1);
    broker.decide(a.req.id, "allow");
    expect(s().state).toBe("done"); // agent chính đã xong lượt từ trước
  });
  it("thông báo bị coi là cũ (đồng hồ hook lệch) mà yêu cầu vẫn được giữ: vẫn 'Cần bạn'", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 50_000, { toolName: "Bash", toolUseId: "b" }));
    ask(1000, "Bash");
    expect(s()).toMatchObject({ state: "waiting", waitingMessage: "Xin quyền: Bash" });
  });
  it("hai yêu cầu: trả lời cái đầu thì chuyển sang mô tả cái còn lại (mốc của chính nó), trả lời nốt mới hết chờ", () => {
    apply(ev("prompt", 0));
    const a = ask(20, "Bash"), b = ask(30, "Edit");
    expect(s().waitingMessage).toBe("Xin quyền: Bash"); // cũ nhất đứng đầu, khớp thẻ đang hiện
    const first = s().waitingSince;
    broker.decide(a.req.id, "deny");
    expect(s()).toMatchObject({ state: "waiting", waitingMessage: "Xin quyền: Edit", waitingSince: b.req.createdAt });
    expect(s().waitingSince).not.toBe(first);
    broker.decide(b.req.id, "allow");
    expect(s().state).toBe("running");
  });
  it("phiên đã kết thúc thì không bị kéo về 'Cần bạn'", () => {
    apply(ev("prompt", 0)); ask(20, "Bash");
    apply(ev("session_end", 100));
    expect(s().state).toBe("ended");
    expect(broker.list()).toHaveLength(0);
  });
});

describe("hai yêu cầu của hai agent, island đã trả thẻ về terminal", () => {
  it("công cụ của yêu cầu đang mô tả chạy xong là hết 'cần bạn', dù agent khác còn công cụ mở", () => {
    apply(ev("prompt", 0)); for (const [i, a] of ["x", "y"].entries()) { apply(ev("subagent_start", 1 + i, { agentId: a })); apply(ev("tool_start", 10 + i, { toolName: "Bash", toolUseId: a, toolSummary: "npm test", agentId: a })); }
    const one = ask(20, "Bash", "x"), two = ask(30, "Bash", "y");
    broker.decide(two.req.id, "allow"); broker.decide(one.req.id, "terminal"); // lệnh của y đang chạy
    expect(s()).toMatchObject({ state: "waiting", waitingAgentId: "x" });
    apply(ev("tool_end", 9000, { toolName: "Bash", toolUseId: "x", agentId: "x" }));
    expect(s().state).toBe("running");
  });
});

describe("hai agent phụ cùng xin quyền, cả hai thẻ đã trả về terminal (hết 590 s)", () => {
  const both = () => {
    apply(ev("prompt", 0)); for (const [i, a] of ["x", "y"].entries()) { apply(ev("subagent_start", 1 + i, { agentId: a })); apply(ev("tool_start", 10 + i, { toolName: "Bash", toolUseId: a, toolSummary: "npm test", agentId: a })); }
    return [ask(20, "Bash", "x"), ask(30, "Bash", "y")] as const;
  };
  it("trả lời một bên không giấu bên còn lại; trả lời nốt thì hết", () => {
    for (const p of both()) broker.decide(p.req.id, "terminal");
    apply(ev("tool_end", 9000, { toolName: "Bash", toolUseId: "x", agentId: "x" }));
    expect(s()).toMatchObject({ state: "waiting", waitingAgentId: "y", waitingSince: NOW + 30 });
    apply(ev("tool_end", 9500, { toolName: "Bash", toolUseId: "y", agentId: "y" }));
    expect(s()).toMatchObject({ state: "running", waitingAgentId: undefined });
  });
  it("agent chính và agent phụ cùng chờ ở terminal: trả lời agent phụ xong vẫn 'cần bạn' cho agent chính", () => {
    apply(ev("prompt", 0)); apply(ev("subagent_start", 1, { agentId: "x" })); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "m", toolSummary: "npm test" }));
    const m = ask(20, "Bash"); broker.decide(m.req.id, "terminal");
    apply(ev("tool_start", 30, { toolName: "Bash", toolUseId: "x", toolSummary: "npm test", agentId: "x" }));
    const x = ask(40, "Bash", "x"); expect(s()).toMatchObject({ waitingAgentId: "x" });
    broker.decide(x.req.id, "allow");
    expect(s()).toMatchObject({ state: "waiting", waitingAgentId: undefined, waitingSince: NOW + 20 });
    apply(ev("tool_end", 9000, { toolName: "Bash", toolUseId: "m" }));
    expect(s()).toMatchObject({ state: "running", mainWaiting: undefined });
  });
  it("agent chính và agent phụ cùng có thẻ: trả lời theo thứ tự nào cũng hết 'cần bạn' khi hết thẻ", () => {
    for (const mainFirst of [true, false]) {
      apply(ev("prompt", mainFirst ? 0 : 10_000)); const t = mainFirst ? 0 : 10_000;
      apply(ev("subagent_start", t + 1, { agentId: `x${t}` })); apply(ev("tool_start", t + 5, { toolName: "Bash", toolUseId: `x${t}`, agentId: `x${t}` }));
      const m = ask(t + 20, "Bash"), x = ask(t + 40, "Bash", `x${t}`); // PreToolUse của agent chính chạy nền, chưa tới
      expect(s().subagents.find((a) => a.id === `x${t}`)!.waiting?.since).toBe(NOW + t + 40);
      for (const p of mainFirst ? [m, x] : [x, m]) { expect(s().state).toBe("waiting"); broker.decide(p.req.id, "allow"); }
      expect(s()).toMatchObject({ state: "running", mainWaiting: undefined, waitingAgentId: undefined });
    }
  });
  it("một bên ở terminal, một bên cho phép trên island (lệnh còn chạy): chỉ còn chờ bên ở terminal", () => {
    const [x, y] = both(); broker.decide(x.req.id, "terminal"); broker.decide(y.req.id, "allow");
    expect(s()).toMatchObject({ state: "waiting", waitingAgentId: "x" });
    apply(ev("tool_end", 9000, { toolName: "Bash", toolUseId: "x", agentId: "x" }));
    expect(s().state).toBe("running");
  });
});

describe("sự kiện cũ tới muộn không gỡ thẻ đang chặn", () => {
  it("prompt và tool_end bản trùng đọc lại từ spool (hook hết 500 ms chờ) khi thẻ mới đã hiện", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "a", toolSummary: "npm test" })); apply(ev("tool_end", 20, { toolName: "Bash", toolUseId: "a", toolSummary: "npm test" }));
    apply(ev("tool_start", 30, { toolName: "Bash", toolUseId: "b", toolSummary: "npm test" }));
    const a = ask(40, "Bash");
    apply(ev("prompt", 0)); apply(ev("tool_end", 20, { toolName: "Bash", toolUseId: "a", toolSummary: "npm test" }));
    expect(broker.list()).toHaveLength(1); expect(a.res.body).toBe(""); expect(s().state).toBe("waiting");
    apply(ev("tool_end", 5000, { toolName: "Bash", toolUseId: "b", toolSummary: "npm test" }));
    expect(broker.list()).toHaveLength(0); expect(s().state).toBe("running");
  });
});

describe("từ chối trên island: Claude Code không bắn PostToolUse cho công cụ bị từ chối", () => {
  it("công cụ bị từ chối thôi 'đang chạy', nhãn việc không quay lại nói về nó", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "a", toolSummary: "npm test" }));
    const a = ask(20, "Bash"); broker.decide(a.req.id, "deny");
    expect(s().timeline.filter((t) => t.open)).toEqual([]);
    apply(ev("tool_start", 100, { toolName: "Read", toolUseId: "r", toolSummary: "a.ts" })); apply(ev("tool_end", 200, { toolName: "Read", toolUseId: "r" }));
    expect(s().currentAction).not.toBe("Bash: npm test");
  });
  it("hai lệnh cùng loại đang mở mà không đối chiếu được nội dung: không đoán", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "a", toolSummary: "x 1" })); apply(ev("tool_start", 11, { toolName: "Bash", toolUseId: "b", toolSummary: "x 2" }));
    broker.decide(ask(20, "Bash").req.id, "deny");
    expect(s().timeline.filter((t) => t.open)).toHaveLength(2);
  });
});

describe("trả lời ở terminal (hook đóng kết nối)", () => {
  it("hết 'Cần bạn' ngay, không đợi lệnh chạy xong", () => {
    apply(ev("prompt", 0)); apply(ev("tool_start", 10, { toolName: "Bash", toolUseId: "b" }));
    const a = ask(20, "Bash");
    a.res.close();
    expect(broker.list()).toHaveLength(0);
    expect(s()).toMatchObject({ state: "running" });
    expect(s().waitingMessage).toBeUndefined();
  });
  it("còn yêu cầu khác của phiên thì vẫn chờ", () => {
    apply(ev("prompt", 0));
    const a = ask(20, "Bash"); ask(30, "Edit");
    a.res.close();
    expect(s()).toMatchObject({ state: "waiting", waitingMessage: "Xin quyền: Edit" });
  });
  it("hết giờ giữ (590 s) hay bấm 'Trả lời ở terminal': terminal vẫn đang hỏi, giữ 'Cần bạn'", () => {
    apply(ev("prompt", 0));
    const a = ask(20, "Bash");
    mono += 590_000; a.res.close();
    expect(s().state).toBe("waiting");
    const b = ask(40, "Edit");
    broker.decide(b.req.id, "terminal");
    expect(s().state).toBe("waiting");
  });
  it("môi trường từ xa: đứt đường truyền không chứng tỏ đã trả lời", () => {
    apply(ev("prompt", 0));
    ask(20, "Bash", undefined, "ssh: may-chu").res.close();
    expect(s().state).toBe("waiting");
  });
  it("câu hỏi và kế hoạch cũng hết chờ khi đã trả lời trên island", () => {
    apply(ev("prompt", 0));
    const a = ask(20, "ExitPlanMode");
    expect(s().waitingReason).toBe("plan");
    broker.decide(a.req.id, "deny");
    expect(s().state).toBe("running");
  });
});

describe("đồng hồ máy thay đổi, máy ngủ (A12)", () => {
  let wall = 0, mono = 0;
  beforeEach(() => { wall = NOW; mono = 1000; store.clock = { now: () => wall, mono: () => mono }; });
  const go = (ms: number) => { wall += ms; mono += ms; };
  const at = (type: AgentEvent["type"], x: Partial<AgentEvent> = {}): AgentEvent => ({ ...ev(type, 0, x), ts: wall });

  it("đồng hồ lùi 30 giây (NTP): Stop ngay sau đó không bị coi là cũ", () => {
    store.apply(at("prompt")); go(20_000); store.apply(at("tool_start", { toolName: "Bash", toolUseId: "b" }));
    go(1000); wall -= 30_000; go(1000);
    store.apply(at("turn_stop"));
    expect(s().state).toBe("done");
    expect(s().doneAt! - s().turnStartedAt!).toBe(22_000); // đúng thời gian thật đã trôi
  });
  it("lùi giờ mà chỉ có lượt quét: thời gian đã chạy không âm, không tụt", () => {
    store.apply(at("prompt")); go(40_000); store.sweep(wall);
    const before = wall - s().turnStartedAt!;
    wall -= 3_600_000; go(20_000); store.sweep(wall);
    expect(wall - s().turnStartedAt!).toBe(before + 20_000);
    expect(s().lastEventAt).toBeLessThanOrEqual(wall);
  });
  it("lệch vài chục ms là dao động bình thường: không đụng gì", () => {
    store.apply(at("prompt")); const x = s(); go(5000); wall -= 40; store.sweep(wall);
    expect(s()).toBe(x);
  });
  it("đồng hồ nhảy TỚI 1 giờ (chỉnh giờ): phiên đang chạy không thành 'im lặng' và không cộng thêm 1 giờ", () => {
    store.apply(at("prompt")); go(10_000); wall += 3_600_000; store.sweep(wall);
    expect(s().state).toBe("running");
    expect(wall - s().turnStartedAt!).toBe(10_000);
  });
  it("nhảy tới không đổi mốc của phiên đã xong (kết quả đã xem không thành chưa xem)", () => {
    store.apply(at("prompt")); go(1000); store.apply(at("turn_stop")); const d = s().doneAt;
    wall += 3_600_000; store.sweep(wall);
    expect(s().doneAt).toBe(d);
  });
  it("sự kiện mang mốc tương lai (hook khởi động trước lúc lùi giờ) không làm sự kiện sau bị nuốt", () => {
    store.apply(at("prompt")); go(5000);
    store.apply({ ...at("tool_start", { toolName: "Read", toolUseId: "r" }), ts: wall + 40_000 });
    go(1000); store.apply(at("turn_stop"));
    expect(s().state).toBe("done");
  });
  it("máy ngủ 8 tiếng: Codex (không PID) đang chờ duyệt vẫn 'Cần bạn' khi dậy; phiên đang chạy có thời gian lên tiếng trước khi bị coi là im lặng", () => {
    store.apply(at("prompt")); store.apply(at("notification", { notificationType: "permission_prompt", message: "Xin quyền: Bash" }));
    store.apply({ ...at("prompt"), sessionId: "s2" });
    store.sweep(wall); go(20_000); store.sweep(wall);
    go(8 * 3_600_000); store.sweep(wall);
    expect(s().state).toBe("waiting");
    expect(store.get("s2")!.state).toBe("running");
    expect(store.awakeSince).toBe(wall);
    for (let i = 0; i < 10; i++) { go(20_000); store.sweep(wall); }
    expect(store.get("s2")!.state).toBe("stale");
  });
  it("nạp lại sau khi giờ máy đã lùi: mốc không nằm ở tương lai", () => {
    store.apply(at("prompt")); go(5000); store.apply(at("tool_start", { toolName: "Read", toolUseId: "r" })); store.flush();
    const next = new SessionStore(join(dir, "s.json"));
    const later = wall - 600_000;
    next.clock = { now: () => later, mono: () => 5 };
    next.load();
    const r = next.get("s1")!;
    expect(r.lastEventAt).toBeLessThanOrEqual(later);
    expect(r.lastEventAt - r.turnStartedAt!).toBe(5000);
    next.flush();
  });
});

describe("nạp lại sau khi mở lại app", () => {
  it("mã yêu cầu quyền của lần chạy trước không được giữ", () => {
    writeFileSync(join(dir, "k.json"), JSON.stringify([{ id: "real", projectName: "p", cwd: "", source: "cli", state: "waiting", waitingReason: "permission", waitingPerm: 1, startedAt: 1, lastEventAt: Date.now(), timeline: [], subagents: [], stats: { toolCalls: 0, filesEdited: 0 }, seen: [] }]));
    const k = new SessionStore(join(dir, "k.json")); k.load();
    expect(k.get("real")).toMatchObject({ state: "waiting" });
    expect(k.get("real")!.waitingPerm).toBeUndefined();
  });
});

describe("mã yêu cầu quyền không trùng giữa hai lần chạy app", () => {
  it("điện thoại/cửa sổ còn giữ mã cũ không thể quyết nhầm yêu cầu mới", () => {
    const one = new PermissionBroker({ firstId: 1_700_000_000_000 }), two = new PermissionBroker({ firstId: 1_700_000_060_000 });
    const old = one.add("s", { tool_name: "Bash", tool_input: { command: "ls" } }, new Res() as unknown as ServerResponse);
    const res = new Res();
    const fresh = two.add("s", { tool_name: "Bash", tool_input: { command: "npm publish" } }, res as unknown as ServerResponse);
    expect(fresh.id).not.toBe(old.id);
    expect(Number.isSafeInteger(fresh.id)).toBe(true);
    expect(two.decide(old.id, "allow")).toBe(false);
    expect(res.body).toBe("");
    two.releaseAll(); one.releaseAll();
  });
  it("mặc định vẫn đếm từ 1", () => {
    const b = new PermissionBroker();
    expect(b.add("s", { tool_name: "Bash", tool_input: { command: "ls" } }, new Res() as unknown as ServerResponse).id).toBe(1);
    b.releaseAll();
  });
});
