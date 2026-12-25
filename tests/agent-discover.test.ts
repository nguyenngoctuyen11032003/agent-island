import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serialize } from "node:v8";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLOUD_BUSY_MAX_MS, CLOUD_STALE_MS, cloudRows, decodeIdbValue, planCloud, readCloudSessions, snappyUncompress, type CloudSession } from "../src/adapters/claude-cloud";
import { pendingToolOf, planLive, projectSlug, readLiveClaudeSessions } from "../src/adapters/claude-live";
import { SessionStore } from "../src/main/store";

const NOW = Date.parse("2026-12-24T07:50:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** Snappy chỉ dùng literal (đủ cho fixture). */
function snappyLiteral(data: Buffer): Buffer {
  const head: number[] = [];
  let n = data.length;
  do { head.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n >>>= 7; } while (n);
  const len = Buffer.alloc(5);
  len[0] = 63 << 2;
  len.writeUInt32LE(data.length - 1, 1);
  return Buffer.concat([Buffer.from(head), len, data]);
}
/** Giống Chromium: vỏ IDB nén, đầu Blink, rồi V8 ghi số bản cao hơn của Node. */
function idbBlob(value: unknown): Buffer {
  const v8 = Buffer.from(serialize(value));
  v8[1] = 16;
  return Buffer.concat([Buffer.from([0xff, 0x11, 0x02]), snappyLiteral(Buffer.concat([Buffer.from([0xff, 0x15]), v8]))]);
}

const UUID = "00000000-aaaa-4bbb-8ccc-000000000001";
const row = (over: Record<string, unknown> = {}) => ({
  uuid: UUID, name: "Phiên đám mây mẫu", platform: "CLAUDE_AI", model: "claude-opus-5-6",
  workspace_session_id: "cse_0001", live_status: "running", live_status_started_at: iso(NOW - 330_000), updated_at: iso(NOW - 330_000), ...over,
});
const list = (...rows: unknown[]) => ({ buster: "x:conversations_v3", clientState: { queries: [{ state: { data: { pages: [{ data: rows }] } } }] } });

describe("đọc đệm của app Claude", () => {
  it("giải nén snappy có tham chiếu lùi", () => {
    // "abcabcabc": literal "abc" + copy (offset 3, dài 6)
    expect(snappyUncompress(Buffer.from([9, 2 << 2, 97, 98, 99, ((6 - 4) << 2) | 1, 3])).toString()).toBe("abcabcabc");
    expect(() => snappyUncompress(Buffer.from([9, ((6 - 4) << 2) | 1, 3]))).toThrow();
  });
  it("giải mã giá trị IndexedDB và chỉ lấy hội thoại có phiên đám mây", () => {
    const rows = cloudRows(decodeIdbValue(idbBlob(list(row(), { uuid: "u2", name: "chat thường", platform: "CLAUDE_AI", updated_at: iso(NOW), live_status: "running" }))));
    expect(rows).toEqual([{ id: `cloud-${UUID}`, name: "Phiên đám mây mẫu", status: "running", startedAt: NOW - 330_000, updatedAt: NOW - 330_000, seenAt: NOW - 330_000, fetchedAt: 0, unread: false, ref: "cse_0001" }]);
  });
  it("trạng thái lạ: chờ thì là chờ, còn lại coi như nghỉ", () => {
    expect(cloudRows(list(row({ live_status: "requires_action" })))![0]!.status).toBe("waiting");
    expect(cloudRows(list(row({ live_status: undefined })))![0]!.status).toBe("idle");
  });
  it("needs_input đứng trên live_status: đang chờ bạn, không phải đang chạy hay đã xong", () => {
    for (const live_status of ["running", null]) expect(cloudRows(list(row({ needs_input: true, live_status })))![0]!.status).toBe("waiting");
  });
  it("phiên Cowork trên đám mây cũng được đọc, không đếm hai lần khi đã có trong danh sách chat", () => {
    const cowork = (over: Record<string, unknown> = {}) => ({ sessionId: "cse_09Zz", title: "Sắp xếp hồ sơ", isRunning: true, liveStatus: "running", isArchived: false, unread: false, lastActivityAt: NOW - 1000, createdAt: NOW - 9000, userSelectedFolders: ["D:\\Code\\hoso"], ...over });
    const rows = cloudRows(list(row(), cowork(), cowork({ sessionId: "session_0001" }), cowork({ sessionId: "cse_x", isArchived: true })))!;
    expect(rows.map((r) => [r.id, r.status, r.cwd])).toEqual([[`cloud-${UUID}`, "running", undefined], ["cloud-cowork-cse_09Zz", "running", "D:\\Code\\hoso"]]);
  });
  it("dữ liệu rác hoặc không phải danh sách: không biết (null)", () => {
    expect(decodeIdbValue(Buffer.from("không phải gì cả"))).toBeNull();
    expect(decodeIdbValue(Buffer.from([0xff, 0x11, 0x02, 0x05, 0xff]))).toBeNull();
    expect(cloudRows({ settings: { a: 1 } })).toBeNull();
  });
});

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-discover-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function appData(value: unknown, mtime = NOW - 60_000): string {
  const root = join(dir, "app");
  const blob = join(root, "IndexedDB", "https_claude.ai_0.indexeddb.blob", "1", "08");
  mkdirSync(blob, { recursive: true });
  writeFileSync(join(blob, "857"), idbBlob(value));
  utimesSync(join(blob, "857"), mtime / 1000, mtime / 1000);
  writeFileSync(join(root, "lockfile"), "");
  utimesSync(join(root, "lockfile"), (NOW - 3600_000) / 1000, (NOW - 3600_000) / 1000);
  const spaces = join(root, "local-agent-mode-sessions", "acct", "org");
  mkdirSync(spaces, { recursive: true });
  writeFileSync(join(spaces, "remote-session-spaces.json"), JSON.stringify({ entries: [{ sessionId: "session_0001", folders: ["D:\\Code\\vidu\\du-an-dam-may"] }] }));
  return root;
}

describe("readCloudSessions", () => {
  it("lấy phiên kèm thư mục dự án", () => {
    const got = readCloudSessions(NOW, [appData(list(row()))], "win32");
    expect(got?.map((r) => [r.name, r.status, r.cwd])).toEqual([["Phiên đám mây mẫu", "running", "D:\\Code\\vidu\\du-an-dam-may"]]);
  });
  it("app còn mở mà đệm lâu không ghi: vẫn tin; chỉ bỏ 'đang chạy' khi quá lâu, dòng đang nghỉ giữ lại", () => {
    const root = appData(list(row(), row({ uuid: "00000000-aaaa-4bbb-8ccc-000000000002", live_status: null })));
    expect(readCloudSessions(NOW + CLOUD_STALE_MS + 61_000, [root], "win32")?.length).toBe(2);
    expect(readCloudSessions(NOW + CLOUD_BUSY_MAX_MS, [root], "win32")?.map((r) => [r.status, !!r.unknown])).toEqual([["idle", true], ["idle", false]]);
    // macOS không có lockfile: đệm cũ thì không biết.
    expect(readCloudSessions(NOW + CLOUD_STALE_MS + 61_000, [root], "darwin")).toBeNull();
  });
  it("app đã đóng hoặc đệm của lần chạy trước: không biết", () => {
    const root = appData(list(row()));
    utimesSync(join(root, "lockfile"), NOW / 1000, NOW / 1000);
    expect(readCloudSessions(NOW, [root], "win32")).toBeNull();
    rmSync(join(root, "lockfile"));
    expect(readCloudSessions(NOW, [root], "win32")).toBeNull();
  });
});

const store = () => {
  const s = new SessionStore(join(dir, "sessions.json"));
  s.clock = { now: () => clock, mono: () => clock };
  s.pidAlive = () => true;
  return s;
};
let clock = NOW;
const missing = new Map<string, number>();
function feed(s: SessionStore, rows: CloudSession[] | null) {
  // Đường dẫn thật: quét kèm dọn phiên quá hạn.
  (s as unknown as { prune(now: number): boolean }).prune(clock);
  const known = new Map(s.all().map((x) => [x.id, { state: x.state, lastEventAt: x.lastEventAt }]));
  const plan = planCloud(rows, known, missing, clock);
  for (const e of plan.events) s.apply(e);
  for (const id of plan.touch) s.touch(id, clock);
  for (const t of plan.titles) s.patch(t.id, { title: t.title });
  s.sweep(clock);
}
const cloud = (over: Partial<CloudSession> = {}): CloudSession => ({ id: `cloud-${UUID}`, name: "Phiên đám mây mẫu", status: "running", startedAt: NOW - 330_000, updatedAt: NOW - 330_000, seenAt: NOW, fetchedAt: NOW, unread: false, ref: "cse_0001", cwd: "D:\\Code\\vidu\\du-an-dam-may", ...over });

describe("phiên đám mây trong kho phiên", () => {
  beforeEach(() => { clock = NOW; missing.clear(); });

  it("đang chạy: hiện đúng tên, dự án, mốc bắt đầu; chạy lâu không bị coi là im lặng", () => {
    const s = store();
    feed(s, [cloud()]);
    for (let i = 0; i < 30; i++) { clock += 20_000; feed(s, [cloud()]); }
    const x = s.get(`cloud-${UUID}`)!;
    expect([x.state, x.title, x.projectName, x.source, x.turnStartedAt]).toEqual(["running", "Phiên đám mây mẫu", "du-an-dam-may", "desktop", NOW - 330_000 + 1]);
  });
  it("xong rồi chạy lại: xong → đang chạy", () => {
    const s = store();
    feed(s, [cloud()]);
    clock += 20_000; feed(s, [cloud({ status: "idle", updatedAt: clock - 5000 })]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("done");
    clock += 60_000; feed(s, [cloud({ startedAt: clock - 3000, updatedAt: clock - 3000 })]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("running");
  });
  it("chờ bạn rồi trả lời xong", () => {
    const s = store();
    feed(s, [cloud()]);
    clock += 20_000; feed(s, [cloud({ status: "waiting", updatedAt: clock })]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("waiting");
    clock += 20_000; feed(s, [cloud({ startedAt: clock - 1000, updatedAt: clock - 1000 })]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("running");
  });
  it("đã đọc và đang nghỉ là lịch sử, không phải agent; đang chạy hoặc chưa xem thì liệt kê", () => {
    const s = store();
    feed(s, [cloud({ status: "idle", updatedAt: NOW - 3600_000 })]);
    expect(s.all()).toEqual([]);
    feed(s, [cloud({ status: "idle", unread: true, updatedAt: NOW - 3600_000 })]);
    expect(s.all().map((x) => x.state)).toEqual(["idle"]);
    clock += 20_000; feed(s, [cloud({ status: "idle", updatedAt: NOW - 3600_000 })]);
    expect(s.all().filter((x) => x.state !== "ended")).toEqual([]);
  });
  it("chưa từng thấy mà đang nghỉ: chưa xem thì liệt kê (không báo xong), phiên quá cũ thì thôi", () => {
    const s = store();
    feed(s, [cloud({ status: "idle", updatedAt: NOW - 30 * 3600_000 })]);
    expect(s.all()).toEqual([]);
    feed(s, [cloud({ status: "idle", unread: true, updatedAt: NOW - 3600_000 })]);
    const x = s.get(`cloud-${UUID}`)!;
    expect([x.state, x.doneAt, x.title]).toEqual(["idle", undefined, "Phiên đám mây mẫu"]);
    const t = store();
    feed(t, [cloud({ status: "idle", unread: true, updatedAt: NOW - 90 * 3600_000 })]);
    expect(t.all().length).toBe(1);
    // Ở lại qua mốc dọn 48 giờ khi còn chưa xem.
    for (let i = 0; i < 60; i++) { clock += 3600_000; feed(t, [cloud({ status: "idle", unread: true, updatedAt: NOW - 90 * 3600_000 })]); }
    expect(t.all().length).toBe(1);
  });
  it("trạng thái quá cũ: rời danh sách nếu đã đọc (còn chưa xem thì về nghỉ), không báo xong", () => {
    const s = store();
    feed(s, [cloud()]);
    clock += 20_000; feed(s, [cloud({ status: "idle", unknown: true, unread: true })]);
    const x = s.get(`cloud-${UUID}`)!;
    expect([x.state, x.doneAt]).toEqual(["idle", undefined]);
    clock += 20_000; feed(s, [cloud({ status: "idle", unknown: true, unread: true })]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("idle");
  });
  it("chưa xem từ nhiều tuần trước thì không liệt kê; hết hạn liệt kê thì rời danh sách ngay", () => {
    const s = store();
    feed(s, [cloud({ status: "idle", unread: true, updatedAt: NOW - 90 * 24 * 3600_000 })]);
    expect(s.all()).toEqual([]);
    feed(s, [cloud({ status: "idle", unread: true, updatedAt: NOW - 3600_000 })]);
    clock += 8 * 24 * 3600_000; feed(s, [cloud({ status: "idle", unread: true, updatedAt: NOW - 3600_000 })]);
    expect(s.all().filter((x) => x.state !== "ended")).toEqual([]);
  });
  it("không còn biết (đóng app): kết thúc êm, không báo xong; app mở lại vẫn chạy thì sống lại", () => {
    const s = store();
    feed(s, [cloud()]);
    clock += 20_000; feed(s, null);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("running");
    clock += 20_000; feed(s, null);
    expect([s.get(`cloud-${UUID}`)!.state, s.get(`cloud-${UUID}`)!.endedBy]).toEqual(["ended", "probe"]);
    clock += 20_000; feed(s, [cloud()]);
    expect(s.get(`cloud-${UUID}`)!.state).toBe("running");
  });
});

function registry(pid: number, over: Record<string, unknown>) {
  const sessions = join(dir, "cfg", "sessions");
  mkdirSync(sessions, { recursive: true });
  const j = { pid, sessionId: `s-${pid}`, cwd: `d:\\Code\\p${pid}`, name: `Việc ${pid}`, status: "busy", kind: "interactive", entrypoint: "claude-vscode", ...over };
  writeFileSync(join(sessions, `${pid}.json`), JSON.stringify(j));
  const project = join(dir, "cfg", "projects", projectSlug(String(j.cwd)));
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${j.sessionId}.jsonl`), "{}\n");
}

describe("phiên trên máy chưa có hook nào", () => {
  it("chỉ lấy phiên tương tác còn sống, bỏ chạy nền/SDK/nội bộ", () => {
    registry(1, {});
    registry(2, { entrypoint: "cli", status: "idle" });
    registry(3, { kind: "bg" });
    registry(4, { entrypoint: "sdk-cli" });
    registry(5, {});
    registry(6, { cwd: "C:\\Users\\x\\.agent-island\\assistant-cwd" });
    const got = readLiveClaudeSessions(join(dir, "cfg"), (p) => p !== 5, ["C:\\Users\\x\\.agent-island"]);
    expect(got.map((g) => [g.pid, g.source, g.busy])).toEqual([[1, "vscode", true], [2, "cli", false]]);
  });
  it("3 agent ở 3 dự án (2 VS Code + 1 đám mây) đều hiện, không nhân đôi phiên hook đã báo", () => {
    clock = Date.now(); missing.clear();
    registry(1, {});
    registry(2, {});
    const s = store();
    s.apply({ sessionId: "s-1", type: "prompt", ts: clock - 1000, source: "vscode", cwd: "d:\\Code\\p1", message: "việc 1" });
    const added = new Set<string>();
    const run = () => {
      const plan = planLive(readLiveClaudeSessions(join(dir, "cfg"), () => true), s.all(), added, () => true, clock);
      for (const e of plan.events) s.apply(e);
      for (const t of plan.titles) s.patch(t.id, { title: t.title });
      feed(s, [cloud({ startedAt: clock - 330_000, updatedAt: clock - 330_000 })]);
    };
    run(); clock += 1000; run();
    expect(s.all().map((x) => [x.projectName, x.state]).sort()).toEqual([["du-an-dam-may", "running"], ["p1", "running"], ["p2", "running"]]);
  });
});

describe("sổ phiên: các trường hợp dễ sai", () => {
  const live = (over: Record<string, unknown> = {}) => ({ sessionId: "A", pid: 100, cwd: "d:\\Code\\p", source: "vscode" as const, busy: false, ...over });
  const run = (s: SessionStore, l: ReturnType<typeof live>[], added: Set<string>, alive: (p: number) => boolean = () => true) => {
    for (const e of planLive(l, s.all(), added, alive, clock).events) s.apply(e);
  };
  beforeEach(() => { clock = Date.now(); });

  it("tệp sót từ trước khi khởi động máy không thành phiên ma", () => {
    registry(1, { startedAt: 1000 });
    registry(2, { startedAt: Date.now() });
    expect(readLiveClaudeSessions(join(dir, "cfg"), () => true, [], Date.now() - 3600_000).map((g) => g.pid)).toEqual([2]);
  });
  it("cùng tiến trình đổi mã phiên (/clear): chỉ còn một thẻ", () => {
    const s = store(); const added = new Set<string>();
    run(s, [live()], added);
    clock += 1000; run(s, [live({ sessionId: "B" })], added);
    expect(s.all().filter((x) => x.state !== "ended").map((x) => x.id)).toEqual(["B"]);
  });
  it("phiên bị coi là đã kết thúc mà sổ còn sống với PID mới: hiện lại", () => {
    const s = store(); const added = new Set<string>();
    run(s, [live()], added);
    s.pidAlive = () => false; s.sweep(clock);
    expect(s.get("A")!.state).toBe("ended");
    s.pidAlive = () => true; clock += 1000; run(s, [live({ pid: 333 })], added);
    expect([s.get("A")!.state, s.get("A")!.pid]).toEqual(["idle", 333]);
  });
  it("phiên đã đóng đàng hoàng (SessionEnd) hoặc bạn đã xóa thì không tự hiện lại", () => {
    const s = store(); const added = new Set<string>();
    run(s, [live()], added);
    clock += 1000; s.apply({ sessionId: "A", type: "session_end", source: "vscode", ts: clock });
    clock += 1000; run(s, [live()], added);
    expect(s.get("A")!.state).toBe("ended");
    s.clearHistory(); run(s, [live()], added);
    expect(s.all()).toEqual([]);
  });
  it("đang chạy lệnh dài (transcript đứng yên): vẫn là đang chạy, không bị coi là im lặng", () => {
    const s = store();
    run(s, [live({ busy: true, transcriptMtime: clock - 600_000, pendingTool: { id: "t1", name: "Bash" } })], new Set());
    clock += 600_000; s.sweep(clock);
    expect(s.get("A")!.state).toBe("running");
  });
  it("tìm công cụ còn mở ở đuôi transcript", () => {
    const line = (o: unknown) => JSON.stringify(o);
    const use = (id: string) => line({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash" }] } });
    const res = (id: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id }] } });
    expect(pendingToolOf(["rác", use("a"), res("a"), use("b")].join("\n"))).toEqual({ id: "b", name: "Bash" });
    expect(pendingToolOf([use("a"), res("a")].join("\n"))).toBeUndefined();
  });
});

describe("sổ phiên sửa chỗ hook hụt", () => {
  const live = (over: Record<string, unknown> = {}) => ({ sessionId: "A", pid: 100, cwd: "d:\\Code\\p", source: "vscode" as const, busy: false, ...over });
  const added = new Set<string>();
  const registered = new Map<string, number>();
  const run = (s: SessionStore, l: ReturnType<typeof live>[]) => { for (const e of planLive(l, s.all(), added, () => true, clock, registered).events) s.apply(e); };
  beforeEach(() => { clock = Date.now(); added.clear(); registered.clear(); });

  it("mất Stop: sổ báo nghỉ đủ lâu thì thôi 'đang chạy', không báo xong; còn workflow nền thì giữ nguyên", () => {
    const s = store();
    const start = clock - 5000;
    s.apply({ sessionId: "A", type: "prompt", ts: start, source: "vscode" });
    s.apply({ sessionId: "B", type: "prompt", ts: start, source: "vscode" });
    s.apply({ sessionId: "B", type: "turn_stop", ts: start + 1, source: "vscode", backgroundTasks: [{ id: "w1", type: "workflow", status: "running" }] });
    s.apply({ sessionId: "B", type: "prompt", ts: start + 2, source: "vscode", synthetic: true });
    const idleSince = clock + 1000;
    const rows = () => [live({ idleSince }), live({ sessionId: "B", pid: 101, idleSince })];
    clock += 30_000; run(s, rows());
    expect(s.get("A")!.state).toBe("running");
    clock += 30_000; run(s, rows());
    expect([s.get("A")!.state, s.get("A")!.doneAt, s.get("B")!.state]).toEqual(["idle", undefined, "running"]);
  });
  it("từng có trong sổ rồi vắng hai lượt: kết thúc; chưa từng có trong sổ, từ xa, đám mây thì không đụng", () => {
    const s = store();
    for (const id of ["never", "cloud-x"]) s.apply({ sessionId: id, type: "prompt", ts: clock, source: "cli" });
    s.apply({ sessionId: "remote", type: "prompt", ts: clock, source: "cli", envLabel: "ssh: máy" });
    run(s, [live()]);
    run(s, []);
    expect(s.get("A")!.state).toBe("idle");
    clock += 1000; run(s, []);
    expect([s.get("A")!.state, s.get("A")!.endedBy]).toEqual(["ended", "probe"]);
    expect(["never", "cloud-x", "remote"].map((id) => s.get(id)!.state)).toEqual(["running", "running", "running"]);
  });
  it("workflow ghi sâu trong subagents/: transcript chính đứng yên vẫn là đang chạy, kể cả sau lượt quét", () => {
    registry(1, {});
    const project = join(dir, "cfg", "projects", projectSlug("d:\\Code\\p1"));
    const wf = join(project, "s-1", "subagents", "workflows", "wf_x");
    mkdirSync(wf, { recursive: true });
    writeFileSync(join(wf, "agent-y.jsonl"), "{}\n");
    const old = (clock - 3600_000) / 1000;
    for (const p of [join(project, "s-1.jsonl"), join(project, "s-1", "subagents"), join(project, "s-1", "subagents", "workflows"), wf]) utimesSync(p, old, old);
    const s = store();
    const list = readLiveClaudeSessions(join(dir, "cfg"), () => true);
    for (const e of planLive(list, s.all(), added, () => true, clock).events) s.apply(e);
    expect(s.get("s-1")!.state).toBe("running");
    clock += 130_000;
    utimesSync(join(wf, "agent-y.jsonl"), clock / 1000, clock / 1000);
    s.sweep(clock);
    expect(s.get("s-1")!.state).toBe("running");
  });
});
