import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CWD, L, rig } from "./helpers";

/** G3 C-B3: nhiều khối work/computer cùng lúc không được sinh nhiều CLI; khóa gán TRƯỚC mọi await; các khối sau xếp hàng tuần tự. */
type Res = { convId: string; ok: boolean; text: string; provider: string; model?: string };
function slowRig(over: Parameters<typeof rig>[0] = {}) {
  const results: Res[] = [];
  let gate!: () => void;
  const wait = new Promise<void>((r) => { gate = r; });
  const r = rig({
    ...over,
    deps: { chatResult: (x) => { results.push(x); }, probes: async () => { await wait; return { claude: { installed: true, loggedIn: true } }; }, ...(over.deps ?? {}) },
  });
  return { ...r, results, open: () => gate() };
}
const chat = (convId: string, task = `việc ${convId}`) => ({ task, cwd: CWD, chat: true, level: "full", convId, provider: "claude" }) as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("start đồng thời", () => {
  it("3 lệnh start chạy song song (probes còn đang chờ) chỉ spawn ĐÚNG 1 CLI; hai lệnh sau được xếp hàng, không bị nuốt", async () => {
    const t = slowRig({ settings: { enabled: false } });
    const ps = [t.svc.start(chat("c1")), t.svc.start(chat("c2")), t.svc.start(chat("c3"))];
    t.open();
    const rs = await Promise.all(ps);
    await vi.advanceTimersByTimeAsync(50);
    expect(t.spawned).toHaveLength(1);
    expect(rs[0]).toMatchObject({ ok: true });
    expect(rs[1]).toMatchObject({ ok: true, queued: true });
    expect(rs[2]).toMatchObject({ ok: true, queued: true });
  });
  it("khối xếp hàng chạy lần lượt khi việc trước báo xong; mỗi việc báo về đúng cuộc trò chuyện của nó", async () => {
    const t = slowRig({ settings: { enabled: false } });
    const ps = [t.svc.start(chat("c1")), t.svc.start(chat("c2")), t.svc.start(chat("c3"))];
    t.open(); await Promise.all(ps); await vi.advanceTimersByTimeAsync(50);
    expect(t.spawned).toHaveLength(1);
    t.procs[0]!.out(L.end("xong 1"));
    await vi.advanceTimersByTimeAsync(50);
    expect(t.spawned).toHaveLength(2);
    expect(t.procs[1]!.written[0]).toMatchObject({ message: { content: "việc c2" } });
    t.procs[1]!.out(L.end("xong 2"));
    await vi.advanceTimersByTimeAsync(50);
    expect(t.spawned).toHaveLength(3);
    t.procs[2]!.out(L.end("xong 3"));
    await vi.advanceTimersByTimeAsync(50);
    expect(t.results.map((x) => [x.convId, x.text])).toEqual([["c1", "xong 1"], ["c2", "xong 2"], ["c3", "xong 3"]]);
    // không bao giờ có hai CLI sống cùng lúc
    expect(t.procs[0]!.killed).toBeGreaterThan(0);
    expect(t.procs[1]!.killed).toBeGreaterThan(0);
  });
  it("việc không phải từ chat (khung Chế độ làm việc) thì không xếp hàng: báo bận ngay", async () => {
    const t = slowRig();
    const a = t.svc.start({ task: "a", cwd: CWD });
    const b = t.svc.start({ task: "b", cwd: CWD });
    t.open();
    expect(await b).toMatchObject({ ok: false, code: "busy" });
    expect((await a).ok).toBe(true);
    expect(t.spawned).toHaveLength(1);
  });
  it("hàng đợi có trần (3); vượt thì báo bận", async () => {
    const t = slowRig({ settings: { enabled: false } });
    const ps = ["a", "b", "c", "d", "e", "f"].map((c) => t.svc.start(chat(c)));
    t.open();
    const rs = await Promise.all(ps);
    expect(rs.filter((x) => x.ok && !("queued" in x && x.queued))).toHaveLength(1);
    expect(rs.filter((x) => x.ok && "queued" in x && x.queued)).toHaveLength(3);
    expect(rs.filter((x) => !x.ok)).toHaveLength(2);
  });
  it("bấm Dừng xóa luôn hàng đợi (không tự chạy việc đã xếp sau khi dừng)", async () => {
    const t = slowRig({ settings: { enabled: false } });
    const ps = [t.svc.start(chat("c1")), t.svc.start(chat("c2"))];
    t.open(); await Promise.all(ps); await vi.advanceTimersByTimeAsync(50);
    t.svc.stop("user");
    await vi.advanceTimersByTimeAsync(200);
    expect(t.spawned).toHaveLength(1);
  });
  it("việc xếp hàng mà không bắt đầu được ⇒ báo lỗi về đúng cuộc trò chuyện (không im lặng)", async () => {
    const t = slowRig({ settings: { enabled: false } });
    const ps = [t.svc.start(chat("c1")), t.svc.start({ ...chat("c2"), cwd: "relative/path" })];
    t.open(); await Promise.all(ps); await vi.advanceTimersByTimeAsync(50);
    t.procs[0]!.out(L.end("xong 1"));
    await vi.advanceTimersByTimeAsync(50);
    expect(t.results.find((x) => x.convId === "c2")).toMatchObject({ ok: false });
    expect(t.results.find((x) => x.convId === "c2")!.text.length).toBeGreaterThan(5);
  });
});
