// Thế giới giả lập cho phần theo dõi agent: phong bì hook → normalizeEnvelope → SessionStore + PermissionBroker (nối thật) → roster → board.
// Có ĐÁP ÁN độc lập (người viết kịch bản biết phiên thật sự đang ở đâu) để so với thứ island nói. Không đọc ổ đĩa thật, không mở app.
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { vi } from "vitest";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { normalizeEnvelope } from "../../src/adapters/registry";
import { turnHint, type TranscriptStats } from "../../src/adapters/transcript";
import { BOARD_STATUSES, buildBoard, type AgentBoard, type BoardSessionInput } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import { stalePermsFor } from "../../src/core/notify-class";
import type { AgentEvent } from "../../src/core/types";
import { linkPermissionWaits } from "../../src/main/perm-wait";
import { PermissionBroker } from "../../src/main/permissions";
import { SessionStore } from "../../src/main/store";

export class Res extends EventEmitter {
  body = ""; writableEnded = false; destroyed = false;
  writeHead() { return this; }
  end(b = "") { this.body = b; this.writableEnded = true; }
  close() { if (this.destroyed) return; this.destroyed = true; this.emit("close"); }
}

export class World {
  store: SessionStore;
  broker: PermissionBroker;
  mono = 1000;
  alive = new Set<number>();
  transcripts = new Map<string, TranscriptStats>();
  responses = new Map<number, Res>();
  /** Mốc bắt đầu lượt + thời gian đã chạy lớn nhất từng hiện, để kiểm "không âm, không tụt". */
  private elapsed = new Map<string, { turn: string; ms: number }>();
  private endedSeen = new Map<string, number>();
  turns = new Map<string, number>();
  problems: string[] = [];

  constructor(readonly file: string, start = 1_800_000_000_000) {
    vi.useFakeTimers({ now: start, toFake: ["Date", "setTimeout", "clearTimeout"] });
    this.store = this.newStore();
    this.broker = this.newBroker();
  }
  get now() { return Date.now(); }
  private newStore() {
    const s = new SessionStore(this.file);
    s.clock = { now: () => Date.now(), mono: () => this.mono };
    s.pidAlive = (p) => this.alive.has(p);
    return s;
  }
  private newBroker() { const b = new PermissionBroker({ firstId: Date.now(), mono: () => this.mono }); linkPermissionWaits(this.store, b); return b; }

  /** Thời gian thật trôi qua. */
  pass(ms: number) { this.mono += ms; vi.advanceTimersByTime(ms); }
  /** Người dùng/NTP chỉnh giờ máy: đồng hồ đơn điệu không đổi. */
  shiftWall(ms: number) { vi.setSystemTime(Date.now() + ms); }

  send(env: HookEnvelope): AgentEvent | null {
    const ev = normalizeEnvelope(env, { storePrompt: true });
    if (!ev) return null;
    const was = this.store.get(ev.sessionId);
    this.store.apply(ev);
    for (const id of stalePermsFor(ev, this.broker.list())) this.broker.release(id);
    const s = this.store.get(ev.sessionId)!;
    if (ev.type === "prompt" && s.turnStartedAt === ev.ts && was?.turnStartedAt !== ev.ts) this.turns.set(s.id, (this.turns.get(s.id) ?? 0) + 1); // lượt mới thật sự
    if (was?.state === "ended" && s.state !== "ended" && Math.min(ev.ts, this.now) < (was.endedAt ?? 0)) this.problems.push(`phiên ${s.id} sống lại vì sự kiện CŨ (${ev.type})`);
    this.check();
    return ev;
  }
  /** Hook PermissionRequest: như index.ts, thông báo tổng hợp rồi giữ yêu cầu. */
  ask(env: HookEnvelope): number {
    const p = env.payload;
    this.send({ ...env, payload: { session_id: p.session_id, cwd: p.cwd, hook_event_name: "Notification", notification_type: "permission_prompt", message: `Xin quyền: ${String(p.tool_name)}`, agent_known: true, ...(p.agent_id ? { agent_id: p.agent_id } : {}) } });
    const res = new Res();
    const req = this.broker.add(String(p.session_id), p, res as unknown as ServerResponse, env.agent === "codex" ? "codex" : "claude");
    this.responses.set(req.id, res);
    this.check();
    return req.id;
  }
  /** Lượt quét 20 s của app: PID, im lặng, transcript. */
  sweep() {
    this.store.sweep(this.now);
    for (const s of this.store.all()) {
      const t = this.transcripts.get(s.id);
      const h = t && turnHint(s, t, this.now);
      if (h) this.store.apply(h);
    }
    this.check();
  }
  /** Tắt rồi mở lại app: yêu cầu quyền trả về terminal, phiên nạp lại từ đĩa. */
  restart(offMs: number) {
    this.broker.releaseAll(); // như will-quit; hẹn giờ của lần chạy cũ không được sống tiếp
    this.store.flush();
    this.pass(offMs);
    this.store = this.newStore();
    this.store.load();
    this.broker = this.newBroker();
    this.elapsed.clear();
    this.check();
  }

  board(): AgentBoard {
    const vs = this.store.all().map((s) => { const { seen: _s, ...x } = s; return { ...x, displayName: x.projectName }; }) as unknown as BoardSessionInput[];
    const perms = this.broker.list();
    return buildBoard(vs, buildRoster(vs.filter((v) => !v.hidden) as never, perms as never, this.now), this.now);
  }

  /** Các bất biến phải đúng SAU MỌI sự kiện. */
  check() {
    const bad = (m: string) => this.problems.push(m);
    const perms = this.broker.list();
    const b = this.board();
    const row = new Map(b.items.map((i) => [i.sessionId, i]));
    if (row.size !== b.items.length) bad("một phiên có hai dòng");
    if (BOARD_STATUSES.reduce((n, k) => n + b.counts[k], 0) !== b.items.length) bad("tổng số đếm khác số dòng");
    for (const k of BOARD_STATUSES) if (b.items.filter((i) => i.status === k).length !== b.counts[k]) bad(`số đếm ${k} khác số dòng`);
    if (Object.values(b.needsByReason).reduce((x, y) => x + y, 0) !== b.counts.needs) bad("số 'cần bạn' theo lý do không khớp tổng");
    if (new Set(perms.map((p) => p.id)).size !== perms.length) bad("hai thẻ cùng mã");
    for (const p of perms) {
      const s = this.store.get(p.sessionId);
      if (!s) { bad("thẻ quyền của phiên không tồn tại"); continue; }
      if (s.state !== "waiting") bad(`phiên ${s.id} còn thẻ ${p.tool} mà trạng thái là ${s.state}`);
      if (row.get(p.sessionId)?.status !== "needs") bad(`phiên ${s.id} còn thẻ mà dòng là ${row.get(p.sessionId)?.status}`);
    }
    for (const s of this.store.all()) {
      if (s.state === "ended") {
        const e = this.endedSeen.get(s.id);
        if (e === undefined) this.endedSeen.set(s.id, s.endedAt ?? 0);
        if (s.timeline.some((t) => t.open)) bad(`phiên ${s.id} đã kết thúc còn công cụ mở`);
        continue;
      }
      this.endedSeen.delete(s.id);
      if (s.state !== "waiting" && (s.waitingMessage || s.waitingSince || s.waitingPerm !== undefined)) bad(`phiên ${s.id} hết chờ còn dấu chờ`);
      if (s.state !== "running" && s.state !== "waiting" && s.state !== "stale") { this.elapsed.delete(s.id); continue; }
      if (s.turnStartedAt === undefined) continue;
      const ms = this.now - s.turnStartedAt;
      const turn = String(this.turns.get(s.id) ?? 0);
      const last = this.elapsed.get(s.id);
      if (ms < 0) bad(`phiên ${s.id} thời gian đã chạy âm (${ms})`);
      if (last && last.turn === turn && ms < last.ms - 300) bad(`phiên ${s.id} thời gian đã chạy tụt ${last.ms} → ${ms}`);
      this.elapsed.set(s.id, { turn, ms: Math.max(ms, last?.turn === turn ? last.ms : 0) });
    }
  }
  dispose() { this.broker.releaseAll(); this.store.flush(); vi.useRealTimers(); }
}

export const hook = (sid: string, name: string, ts: number, x: Record<string, unknown> = {}, env: Partial<HookEnvelope> = {}): HookEnvelope => ({
  v: 1, ts, env: { entrypoint: "cli" }, ...env,
  payload: { hook_event_name: name, session_id: sid, cwd: "C:\\work\\demo", ...x },
});
