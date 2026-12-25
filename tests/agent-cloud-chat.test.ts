// Chat thường ở tab Chat của app Claude (không có phiên làm việc đám mây): đang trả lời, vừa xong, và đọc lại khi đệm đổi.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOUD_DONE_MS, CLOUD_PENDING_MS, cloudRows, planCloud, readCloudSessions, watchCloudCache, type CloudSession } from "../src/adapters/claude-cloud";
import { sessionCue } from "../src/core/cue-events";
import { SessionStore } from "../src/main/store";

const NOW = Date.parse("2026-12-24T07:50:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const UUID = "00000000-aaaa-4bbb-8ccc-000000000009";
const ID = `cloud-${UUID}`;

/** Dòng "lạc quan" của hội thoại vừa tạo: không có `platform` lẫn `workspace_session_id`. */
const fresh = (over: Record<string, unknown> = {}) => ({ uuid: UUID, name: "Chat mới", updated_at: iso(NOW - 10_000), last_settled_at: iso(NOW - 10_000), ...over });
const msg = (sender: string, at: number, stop?: string) => ({ sender, created_at: iso(at), updated_at: iso(at), ...(stop ? { stop_reason: stop } : {}), content: [] });
const cache = (rows: unknown[], messages?: unknown[], at = NOW) => ({ clientState: { queries: [
  { queryKey: ["chat_conversation_list", {}, "infinite"], state: { dataUpdatedAt: at, data: { pages: [{ data: rows }] } } },
  ...(messages ? [{ queryKey: ["hub_transcript", { orgUuid: "o" }, { uuid: UUID }], state: { dataUpdatedAt: at, data: { messages } } }] : []),
] } });

describe("đọc chat thường", () => {
  it("dòng lạc quan trong danh sách hội thoại được nhận ra", () => {
    const [r] = cloudRows(cache([fresh()]))!;
    expect([r!.id, r!.status, r!.settledAt, r!.ref]).toEqual([ID, "idle", NOW - 10_000, ""]);
  });
  it("ngoài danh sách hội thoại thì đối tượng na ná không được nhận", () => {
    expect(cloudRows({ clientState: { queries: [{ queryKey: ["project_list"], state: { data: [fresh()] } }] } })).toBeNull();
  });
  it("đối tượng lồng trong dòng (dự án) không thành hội thoại", () => {
    const rows = cloudRows(cache([fresh({ project: { uuid: "p", name: "Dự án", updated_at: iso(NOW) } })]))!;
    expect(rows.map((r) => r.id)).toEqual([ID]);
  });
  it("tin cuối là của bạn, chưa có trả lời: đang chạy, mốc là lúc gửi", () => {
    const [r] = cloudRows(cache([fresh({ last_settled_at: iso(NOW - 600_000) })], [msg("human", NOW - 20_000)]))!;
    expect([r!.status, r!.pending, r!.startedAt, r!.startGuessed]).toEqual(["running", true, NOW - 20_000, undefined]);
  });
  it("trả lời chưa có stop_reason: đang chạy", () => {
    const [r] = cloudRows(cache([fresh({ last_settled_at: undefined })], [msg("human", NOW - 20_000), msg("assistant", NOW - 5000)]))!;
    expect([r!.status, r!.startedAt]).toEqual(["running", NOW - 20_000]);
  });
  it("trả lời đã end_turn: xong, kể cả khi dòng danh sách chưa kịp cập nhật", () => {
    const [r] = cloudRows(cache([fresh({ last_settled_at: iso(NOW - 600_000) })], [msg("human", NOW - 40_000), msg("assistant", NOW - 7000, "end_turn")]))!;
    expect([r!.status, r!.settledAt, r!.askedAt]).toEqual(["idle", NOW - 7000, NOW - 40_000]);
  });
  it("danh sách báo đã lắng sau tin cuối của bạn: không còn đang chạy", () => {
    expect(cloudRows(cache([fresh({ last_settled_at: iso(NOW - 1000) })], [msg("human", NOW - 20_000)]))![0]!.status).toBe("idle");
  });
});

let dir: string;
let clock = NOW;
const missing = new Map<string, number>();
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-cloud-chat-")); clock = NOW; missing.clear(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const make = () => {
  const s = new SessionStore(join(dir, "sessions.json"));
  s.clock = { now: () => clock, mono: () => clock };
  const cues: string[] = [];
  s.onChange = (before) => { for (const x of s.all()) { const c = sessionCue(before.get(x.id), x, { now: clock, doneMinMs: 15_000 }); if (c) cues.push(c.cue); } };
  let applied = 0;
  const feed = (rows: CloudSession[] | null) => {
    const known = new Map(s.all().map((x) => [x.id, { state: x.state, lastEventAt: x.lastEventAt, cloudTurnAt: x.cloudTurnAt, cloudSettledAt: x.cloudSettledAt, cloudPending: x.cloudPending, doneAt: x.doneAt }]));
    const plan = planCloud(rows, known, missing, clock);
    for (const e of plan.events) s.apply(e);
    applied += plan.events.length;
    for (const id of plan.touch) s.touch(id, clock);
    for (const t of plan.titles) s.patch(t.id, { title: t.title });
    for (const t of plan.turns) s.patch(t.id, { cloudTurnAt: t.startedAt });
    for (const t of plan.settled) s.patch(t.id, { cloudSettledAt: t.at });
    for (const t of plan.pending) s.patch(t.id, { cloudPending: t.pending });
    s.sweep(clock);
  };
  return { s, cues, feed, count: () => applied };
};
const read = (rows: unknown[], messages?: unknown[]) => cloudRows(cache(rows, messages, clock))!;

describe("chat thường trong kho phiên", () => {
  it("vừa xong, đã đọc, chưa từng thấy đang chạy: hiện 'xong'; đọc lại cùng đệm không báo lại", () => {
    const { s, feed, count } = make();
    const rows = read([fresh({ last_read_at: iso(NOW) })]);
    feed(rows);
    expect([s.get(ID)!.state, s.get(ID)!.title, s.get(ID)!.doneAt]).toEqual(["done", "Chat mới", NOW - 10_000]);
    const n = count();
    for (let i = 0; i < 5; i++) { clock += 20_000; feed(rows); }
    expect([s.get(ID)!.state, count()]).toEqual(["done", n]);
  });
  it("lịch sử cũ không vào danh sách; hết cửa sổ thì rời danh sách", () => {
    const { s, feed } = make();
    feed(read([fresh({ updated_at: iso(NOW - CLOUD_DONE_MS - 1000), last_settled_at: iso(NOW - CLOUD_DONE_MS - 1000), last_read_at: iso(NOW) })]));
    expect(s.all()).toEqual([]);
    const rows = read([fresh({ last_read_at: iso(NOW) })]);
    feed(rows);
    clock += CLOUD_DONE_MS; feed(rows);
    expect(s.get(ID)!.state).toBe("ended");
  });
  it("lúc mở app, chat xong từ trước vài phút không kêu; vừa xong sau một lượt dài thì kêu một lần", () => {
    const old = make();
    old.feed(read([fresh({ last_settled_at: iso(NOW - 600_000), updated_at: iso(NOW - 600_000) })]));
    expect([old.s.get(ID)!.state, old.cues]).toEqual(["done", []]);
    rmSync(join(dir, "sessions.json"), { force: true });
    const now = make();
    const rows = read([fresh()], [msg("human", NOW - 60_000), msg("assistant", NOW - 10_000, "end_turn")]);
    now.feed(rows);
    clock += 20_000; now.feed(rows);
    expect(now.cues).toEqual(["done"]);
  });
  it("đang chạy rồi xong: báo xong một lần, dòng danh sách tới muộn vài giây không báo lần hai", () => {
    const { s, cues, feed } = make();
    feed(read([fresh({ last_settled_at: undefined })], [msg("human", NOW - 20_000)]));
    expect(s.get(ID)!.state).toBe("running");
    const done = [msg("human", NOW - 20_000), msg("assistant", NOW + 5000, "end_turn")];
    clock += 10_000; feed(read([fresh({ last_settled_at: undefined })], done));
    expect(s.get(ID)!.state).toBe("done");
    const at = s.get(ID)!.doneAt;
    clock += 10_000; feed(read([fresh({ last_settled_at: iso(NOW + 12_000) })], done));
    expect([s.get(ID)!.state, s.get(ID)!.doneAt, cues]).toEqual(["done", at, ["done"]]);
  });
  it("lượt mới trong cùng chat xong giữa hai lần đọc: báo xong lượt đó", () => {
    const { s, feed } = make();
    feed(read([fresh()]));
    clock += 120_000; feed(read([fresh({ updated_at: iso(clock - 3000), last_settled_at: iso(clock - 3000) })]));
    expect([s.get(ID)!.state, s.get(ID)!.doneAt]).toEqual(["done", clock - 3000]);
  });
  it("đọc nhầm bản đệm cũ (vẫn đang chờ trả lời) sau khi đã xong: giữ 'xong'", () => {
    const { s, feed } = make();
    const pending = () => read([fresh({ last_settled_at: undefined })], [msg("human", NOW - 20_000)]);
    feed(pending());
    clock += 10_000; feed(read([fresh()], [msg("human", NOW - 20_000), msg("assistant", NOW, "end_turn")]));
    clock += 1000; feed(pending());
    expect(s.get(ID)!.state).toBe("done");
  });
  it("app Claude đóng rồi mở lại: chat đã báo xong không báo lại", () => {
    const { cues, feed } = make();
    const rows = read([fresh()], [msg("human", NOW - 60_000), msg("assistant", NOW - 10_000, "end_turn")]);
    feed(rows);
    clock += 20_000; feed(null);
    clock += 20_000; feed(null);
    clock += 20_000; feed(rows);
    expect(cues.filter((c) => c === "done")).toEqual(["done"]);
  });
  it("hai lần đọc hụt sát nhau (tệp đang ghi) không kết thúc phiên", () => {
    const { s, feed } = make();
    feed(read([fresh()]));
    clock += 1000; feed(null);
    clock += 1000; feed(null);
    expect(s.get(ID)!.state).toBe("done");
  });
});

describe("báo đúng khi đệm ghi lệch nhịp", () => {
  const unsettled = () => fresh({ last_settled_at: undefined });
  it("danh sách báo đang chạy kèm tin nhắn chưa trả lời: lượt dài quá 5 phút vẫn đang chạy", () => {
    const [r] = cloudRows(cache([fresh({ live_status: "running", last_settled_at: undefined })], [msg("human", NOW - 20_000)]))!;
    expect([r!.status, r!.pending]).toEqual(["running", undefined]);
  });
  it("tin nhắn biến mất giữa lúc đang trả lời: không báo 'xong' giả, chỉ xong một lần khi có mốc lắng", () => {
    const { s, cues, feed } = make();
    const asked = [msg("human", NOW - 20_000)];
    feed(read([unsettled()], asked));
    for (let i = 0; i < 3; i++) {
      clock += 30_000; feed(read([unsettled()]));
      expect(s.get(ID)!.state).toBe("running");
      clock += 30_000; feed(read([unsettled()], asked));
    }
    expect(cues).toEqual([]);
    clock += 10_000; feed(read([fresh({ updated_at: iso(clock - 1000), last_settled_at: iso(clock - 1000) })]));
    expect([s.get(ID)!.state, cues]).toEqual(["done", ["done"]]);
  });
  it("tin nhắn biến mất mà không bao giờ có mốc lắng: quá hạn thì kết thúc êm", () => {
    const { s, cues, feed } = make();
    feed(read([unsettled()], [msg("human", NOW - 20_000)]));
    clock += CLOUD_PENDING_MS + 1000; feed(read([unsettled()]));
    expect([s.get(ID)!.state === "running", s.get(ID)!.doneAt, cues.includes("done")]).toEqual([false, undefined, false]);
  });
  it("trạng thái 'nghỉ' tới trước mốc lắng: cùng một câu chỉ xong một lần", () => {
    const { s, cues, feed } = make();
    const row = (over: Record<string, unknown>) => read([fresh({ workspace_session_id: "cse_1", last_settled_at: iso(NOW - 600_000), ...over })]);
    feed(row({ live_status: "running", live_status_started_at: iso(NOW - 30_000) }));
    clock += 60_000; feed(row({ live_status: "idle" }));
    const at = s.get(ID)!.doneAt;
    clock += 40_000; feed(row({ live_status: "idle", last_settled_at: iso(NOW + 58_000) }));
    expect([s.get(ID)!.state, s.get(ID)!.doneAt, s.get(ID)!.cloudSettledAt, cues]).toEqual(["done", at, NOW + 58_000, ["done"]]);
  });
});

describe("đọc đệm thật trên đĩa", () => {
  const appData = () => {
    const root = join(dir, "app");
    const blob = join(root, "IndexedDB", "https_claude.ai_0.indexeddb.blob", "1", "0a");
    mkdirSync(blob, { recursive: true });
    writeFileSync(join(root, "lockfile"), "");
    return { root, blob };
  };
  it("đang chờ trả lời quá lâu thì thôi 'đang chạy', không kẹt", async () => {
    const { serialize } = await import("node:v8");
    const { root, blob } = appData();
    const at = Date.now();
    writeFileSync(join(blob, "a1"), Buffer.concat([Buffer.from([0xff, 0x15]), serialize(cache([fresh({ updated_at: iso(at), last_settled_at: undefined })], [msg("human", at)], at))]));
    expect(readCloudSessions(at + 1000, [root], "win32")![0]!.status).toBe("running");
    const later = readCloudSessions(at + CLOUD_PENDING_MS + 1000, [root], "win32")![0]!;
    expect([later.status, later.unknown]).toEqual(["idle", true]);
  });
  it("đọc đệm tốn lâu thì lần đọc sau giãn ra", async () => {
    const { root, blob } = appData();
    const calls: number[] = [];
    const stop = watchCloudCache(() => {
      calls.push(performance.now());
      while (performance.now() - calls.at(-1)! < 150) { /* giả lần đọc nặng */ }
    }, () => [root]);
    stop.refresh();
    writeFileSync(join(blob, "a1"), "1");
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 3000 });
    writeFileSync(join(blob, "a2"), "2");
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 5000 });
    expect(calls[1]! - calls[0]!).toBeGreaterThan(1500);
    stop.close();
  }, 15_000);
  it("tệp đệm đổi thì gọi lại trong chừng 1-2 giây, gộp nhiều lần ghi", async () => {
    const { root, blob } = appData();
    const onChange = vi.fn();
    const stop = watchCloudCache(onChange, () => [root]);
    stop.refresh();
    writeFileSync(join(blob, "a1"), "1");
    writeFileSync(join(blob, "a2"), "2");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 800));
    expect(onChange).toHaveBeenCalledTimes(1);
    stop.close();
  });
});
