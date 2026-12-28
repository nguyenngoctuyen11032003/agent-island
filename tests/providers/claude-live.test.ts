import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/core/provider-types";
import { claudeArgs, claudeLiveArgs, createClaudeProvider } from "../../src/main/providers/claude-cli";
import { LiveSession, type LiveSpec } from "../../src/main/providers/claude-live";
import { unsafeReasons } from "../../src/main/providers/safety";

const FAKE = join(__dirname, "fake-live-cli.cjs");
const dirs: string[] = [];
const sessions: LiveSession[] = [];
afterEach(() => { for (const s of sessions.splice(0)) s.close(); for (const d of dirs.splice(0)) { try { rmSync(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); } catch { /* Windows còn giữ tệp: bỏ qua */ } } });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-live-")); dirs.push(d); return d; };

function spec(env: Record<string, string> = {}, over: Partial<LiveSpec> = {}): LiveSpec {
  return { key: "k", exe: process.execPath, args: [FAKE, "--input-format", "stream-json"], cwd: tmp(), env: { ...process.env, AGENT_ISLAND_INTERNAL: "1", ...env }, model: "", ...over };
}
const turn = (messages: Array<{ role: "user" | "assistant"; content: string }>, extra: { convId?: string; signal?: AbortSignal; timeoutMs?: number } = {}) => ({
  convId: extra.convId ?? "c1", messages, fullText: `FULL:${messages.map((m) => m.content).join("|")}`, deltaText: messages.at(-1)!.content,
  signal: extra.signal ?? new AbortController().signal, timeoutMs: extra.timeoutMs ?? 10_000,
});
async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> { const o: StreamEvent[] = []; for await (const e of it) o.push(e); return o; }
const text = (evs: StreamEvent[]) => evs.filter((e) => e.t === "delta").map((e) => (e as { text: string }).text).join("");
const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>) : []);
/** Chờ điều kiện (thăm dò) thay vì ngủ cố định: máy tải nặng khởi động node chậm. Không nới điều kiện, chỉ nới thời gian chờ tối đa. */
async function until(cond: () => boolean, ms = 10_000): Promise<boolean> { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await new Promise((r) => setTimeout(r, 20)); } return cond(); }
// stallMs mặc định 8 s: ngưỡng treo 400 ms cũ bị kích hoạt oan khi tiến trình giả khởi động chậm; test "treo" tự đặt ngưỡng riêng.
const mk = (d?: ConstructorParameters<typeof LiveSession>[0]) => { const s = new LiveSession({ stallMs: 8000, drainMs: 1000, ...d }); sessions.push(s); return s; };

describe("claudeLiveArgs: không nới quyền", () => {
  it("giữ nguyên rào an toàn của claudeArgs, chỉ thêm --input-format stream-json", () => {
    const a = claudeArgs({ system: "s", web: false });
    const l = claudeLiveArgs({ system: "s", web: false });
    expect(l.slice(0, a.length)).toEqual(a);
    expect(l.slice(a.length)).toEqual(["--input-format", "stream-json"]);
    expect(unsafeReasons(l)).toEqual([]);
    expect(l).toContain("--tools"); expect(l[l.indexOf("--tools") + 1]).toBe("");
    expect(l).toContain("--strict-mcp-config"); expect(l).not.toContain("--mcp-config");
    expect(l).toContain("--no-session-persistence");
  });
  it("bật tra web vẫn chỉ WebSearch/WebFetch; model không nằm trong đối số (đổi tại chỗ)", () => {
    const l = claudeLiveArgs({ system: "s", web: true, model: "sonnet" });
    expect(unsafeReasons(l)).toEqual([]);
    expect(l).not.toContain("--model");
  });
});

describe("LiveSession (CLI giả stream-json)", () => {
  it("nhiều lượt trong MỘT tiến trình: lượt sau chỉ gửi câu mới, ngữ cảnh do CLI giữ", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    const e1 = await collect(s.run(sp, turn([{ role: "user", content: "một" }])));
    expect(e1[0]).toEqual({ t: "start" });
    expect(e1.at(-1)).toMatchObject({ t: "done" });
    expect(text(e1)).toBe("t1w0 t1w1 t1w2 t1w3 ");
    const e2 = await collect(s.run(sp, turn([{ role: "user", content: "một" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "hai" }])));
    expect(text(e2)).toBe("t2w0 t2w1 t2w2 t2w3 ");
    const ls = lines(log);
    expect(new Set(ls.map((l) => l.pid)).size).toBe(1);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(1);
    const users = ls.filter((l) => l.ev === "user").map((l) => l.content);
    expect(users).toEqual(["một", "hai"]);
    expect(ls.find((l) => l.ev === "start")!.internal).toBe("1");
  });

  it("warm chỉ dựng tiến trình + initialize: KHÔNG gửi lời nhắn nào cho model; lượt đầu dùng lại tiến trình đã warm", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    s.warm(sp);
    expect(await until(() => lines(log).some((l) => l.ev === "control_request" && l.sub === "initialize"))).toBe(true);
    expect(lines(log).filter((l) => l.ev === "user")).toHaveLength(0);
    const marks: string[] = [];
    await collect(s.run(sp, { ...turn([{ role: "user", content: "alo" }]), trace: (n, x) => marks.push(n + (x?.warm ? ":warm" : ":cold")) }));
    expect(marks).toContain("sent:warm");
    expect(lines(log).filter((l) => l.ev === "start")).toHaveLength(1);
  });

  it("hội thoại có thêm tin tiến trình chưa thấy (việc vừa xong, lệnh làm ngay) → gửi bù, KHÔNG dựng lại", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    const u = (content: string) => ({ role: "user" as const, content }), a = (content: string) => ({ role: "assistant" as const, content });
    await collect(s.run(sp, turn([u("(giờ) một")])));
    await collect(s.run(sp, turn([u("một"), a("t1"), u("vẽ thêm con gà"), a("Được, mình thêm ngay."), a("Vẽ xong rồi."), u("hai")])));
    const ls = lines(log);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(1);
    expect(ls.filter((l) => l.ev === "user").at(-1)!.content).toBe("(Vừa diễn ra trong cuộc trò chuyện:\nNgười dùng: vẽ thêm con gà\nTrợ lý: Được, mình thêm ngay.\nTrợ lý: Vẽ xong rồi.)\n\nhai");
  });

  it("lệch ngữ cảnh (hội thoại khác / tạo lại) → dựng lại và gửi cả lịch sử một lần", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    await collect(s.run(sp, turn([{ role: "user", content: "a" }])));
    // Tạo lại: lịch sử ngắn hơn số tin tiến trình đã nhận.
    await collect(s.run(sp, turn([{ role: "user", content: "a2" }])));
    const ls = lines(log);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(2);
    expect(ls.filter((l) => l.ev === "user").map((l) => l.content)).toEqual(["a", "FULL:a2"]);
    // Hội thoại khác với lịch sử có sẵn: cả lịch sử.
    await collect(s.run(sp, turn([{ role: "user", content: "x" }, { role: "assistant", content: "y" }, { role: "user", content: "z" }], { convId: "c2" })));
    expect(lines(log).filter((l) => l.ev === "user").at(-1)!.content).toBe("FULL:x|y|z");
  });

  it("đổi model tại chỗ bằng set_model (không dựng lại); model lạ → lỗi rõ", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    await collect(s.run(spec({ FAKE_LOG: log }, { model: "sonnet" }), turn([{ role: "user", content: "a" }])));
    const evs = await collect(s.run(spec({ FAKE_LOG: log }, { model: "opus" }), turn([{ role: "user", content: "a" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "b" }])));
    expect(evs.at(-1)).toMatchObject({ t: "done" });
    const ls = lines(log);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(1);
    expect(ls.find((l) => l.ev === "start")!.args).toContain("sonnet");
    expect(ls.some((l) => l.sub === "set_model" && l.model === "opus")).toBe(true);
    const bad = await collect(s.run(spec({ FAKE_LOG: log }, { model: "bogus" }), turn([{ role: "user", content: "a" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "b" }, { role: "assistant", content: "t2w0 t2w1 t2w2 t2w3" }, { role: "user", content: "c" }])));
    expect(bad.at(-1)).toMatchObject({ t: "error", code: "failed" });
  });

  it("câu trả lời đã bị thay (tạo lại bằng nhà cung cấp khác) → gửi lại cả lịch sử đang hiện, không trả lời theo bản cũ", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    await collect(s.run(sp, turn([{ role: "user", content: "một" }])));
    await collect(s.run(sp, turn([{ role: "user", content: "một" }, { role: "assistant", content: "bản của Codex" }, { role: "user", content: "hai" }])));
    expect(lines(log).filter((l) => l.ev === "user").at(-1)!.content).toBe("FULL:một|bản của Codex|hai");
  });
  it("khởi động trước với cấu hình khác lúc đang trả lời → không giết câu trả lời", async () => {
    const s = mk();
    const evs: StreamEvent[] = [];
    for await (const e of s.run(spec({ FAKE_DELAY: "30" }), turn([{ role: "user", content: "một" }]))) { evs.push(e); if (e.t === "delta") s.warm(spec({}, { key: "khác" })); }
    expect(evs.at(-1)).toMatchObject({ t: "done" });
    expect(text(evs)).toBe("t1w0 t1w1 t1w2 t1w3 ");
  });

  it("hủy giữa chừng (barge-in): phát cancelled NGAY, interrupt đúng cách; lượt kế dùng tiến trình cũ", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log, FAKE_WORDS: "200", FAKE_DELAY: "20" });
    const ctl = new AbortController();
    const got: StreamEvent[] = [];
    let abortedAt = 0, cancelledAt = 0;
    for await (const e of s.run(sp, turn([{ role: "user", content: "dài" }], { signal: ctl.signal }))) {
      got.push(e);
      if (e.t === "delta" && got.filter((x) => x.t === "delta").length === 2) { abortedAt = Date.now(); ctl.abort(); }
      if (e.t === "error") cancelledAt = Date.now() - abortedAt;
    }
    expect(got.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    // Đo từ lúc hủy (không phải từ đầu lượt: khởi động tiến trình chậm không được làm đỏ). Câu trả lời đầy đủ cần ≥ 4 s (và lượt sau dùng lại tiến trình này nên cũng chậm như vậy);
    // hủy phải trả về trong ≪ thời gian đó và không đợi hết câu.
    expect(cancelledAt).toBeLessThan(1500);
    expect(got.filter((x) => x.t === "delta").length).toBeLessThan(200);
    const e2 = await collect(s.run(spec({ FAKE_LOG: log, FAKE_WORDS: "3" }), turn([{ role: "user", content: "dài" }, { role: "assistant", content: "t1w0 t1w1" }, { role: "user", content: "tiếp" }], { timeoutMs: 40_000 })));
    expect(e2.at(-1)).toMatchObject({ t: "done" });
    const ls = lines(log);
    expect(ls.some((l) => l.sub === "interrupt")).toBe(true);
    expect(new Set(ls.map((l) => l.pid)).size).toBe(1);
    expect(ls.filter((l) => l.ev === "user").map((l) => l.content).at(-1)).toBe("tiếp");
  }, 40_000);

  it("tiến trình chết trước khi trả lời → dựng lại và gửi lại MỘT lần (kèm cả lịch sử)", async () => {
    const log = join(tmp(), "l.ndjson");
    const flag = join(tmp(), "died");
    const s = mk();
    const evs = await collect(s.run(spec({ FAKE_LOG: log, FAKE_DIE_ONCE_FILE: flag }), turn([{ role: "user", content: "ơi" }])));
    expect(evs.at(-1)).toMatchObject({ t: "done" });
    expect(text(evs)).toContain("t1w0");
    const ls = lines(log);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(2);
    expect(ls.filter((l) => l.ev === "user")).toHaveLength(2);
  });

  it("chết lặp lại → báo lỗi, không thử mãi (đúng 2 lần gửi)", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const evs = await collect(s.run(spec({ FAKE_LOG: log, FAKE_DIE_ON_TURN: "1" }), turn([{ role: "user", content: "ơi" }])));
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "failed" });
    expect(lines(log).filter((l) => l.ev === "user")).toHaveLength(2);
  });

  it("treo (không có dòng nào) → timeout, giết tiến trình; lượt sau chạy tiến trình mới", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk({ stallMs: 1500 });
    const evs = await collect(s.run(spec({ FAKE_LOG: log, FAKE_HANG_ON_TURN: "1" }), turn([{ role: "user", content: "x" }])));
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "timeout" });
    const e2 = await collect(s.run(spec({ FAKE_LOG: log }), turn([{ role: "user", content: "x" }])));
    expect(e2.at(-1)).toMatchObject({ t: "done" });
    expect(new Set(lines(log).map((l) => l.pid)).size).toBe(2);
  });

  it("không chạy được CLI → not_installed", async () => {
    const s = mk();
    const evs = await collect(s.run(spec({}, { exe: join(tmp(), "khong-co.exe"), args: [] }), turn([{ role: "user", content: "x" }])));
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "not_installed" });
  });

  it("khóa cấu hình undefined (idleMs/stallMs) không ghi đè mặc định → tiến trình KHÔNG bị tắt ngay sau lượt đầu", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk({ idleMs: undefined, stallMs: undefined, spawn: undefined });
    const sp = spec({ FAKE_LOG: log });
    await collect(s.run(sp, turn([{ role: "user", content: "a" }])));
    // Nếu undefined ghi đè mặc định, setTimeout(NaN) = 1 ms: tiến trình chết gần như ngay. Chờ một chút rồi kiểm tra còn sống.
    await new Promise((r) => setTimeout(r, 150));
    expect(s.alive).toBe(true);
    await collect(s.run(sp, turn([{ role: "user", content: "a" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "b" }])));
    expect(new Set(lines(log).map((l) => l.pid)).size).toBe(1);
  });

  it("bên nhận thoát vòng lặp ngay khi gặp done (như runProvider): ngữ cảnh vẫn được ghi sổ, lượt sau chỉ gửi câu mới", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log });
    for await (const e of s.run(sp, turn([{ role: "user", content: "a" }]))) if (e.t === "done") break;
    for await (const e of s.run(sp, turn([{ role: "user", content: "a" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "b" }]))) if (e.t === "done") break;
    expect(lines(log).filter((l) => l.ev === "user").map((l) => l.content)).toEqual(["a", "b"]);
    expect(new Set(lines(log).map((l) => l.pid)).size).toBe(1);
  });

  it("rảnh quá hạn → tự tắt; close() khi đang trả lời thì đợi xong lượt", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk({ idleMs: 700 });
    await collect(s.run(spec({ FAKE_LOG: log }), turn([{ role: "user", content: "a" }])));
    expect(s.alive).toBe(true);
    expect(await until(() => !s.alive, 8000)).toBe(true);
    const s2 = mk();
    const it2 = s2.run(spec({ FAKE_LOG: log, FAKE_WORDS: "6", FAKE_DELAY: "20" }), turn([{ role: "user", content: "b" }]));
    const out: StreamEvent[] = [];
    for await (const e of it2) { out.push(e); if (out.length === 2) s2.close(); }
    expect(out.at(-1)).toMatchObject({ t: "done" });
    expect(await until(() => !s2.alive, 5000)).toBe(true);
  });

  it("G3 C-H1: 30 lượt với cửa sổ tin bị chặn 25 → vẫn MỘT tiến trình, mỗi lượt chỉ gửi câu mới", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log, FAKE_WORDS: "2" });
    const all: Array<{ role: "user" | "assistant"; content: string }> = [];
    const CAP = 25; // giống composeOutgoing: pastLimit 24 + câu hỏi
    for (let i = 1; i <= 30; i++) {
      all.push({ role: "user", content: `hỏi ${i}` });
      const win = all.slice(-CAP);
      const evs = await collect(s.run(sp, turn(win)));
      expect(evs.at(-1)).toMatchObject({ t: "done" });
      all.push({ role: "assistant", content: text(evs).trim() });
    }
    const ls = lines(log);
    expect(new Set(ls.map((l) => l.pid)).size).toBe(1);
    expect(ls.filter((l) => l.ev === "start")).toHaveLength(1);
    expect(ls.filter((l) => l.ev === "user").map((l) => l.content)).toEqual(Array.from({ length: 30 }, (_, i) => `hỏi ${i + 1}`));
  }, 60_000);

  it("G3 C-H1: tạo lại câu trả lời ở cửa sổ đầy (không trượt) vẫn bị coi là lệch → gửi lại cả lịch sử", async () => {
    const log = join(tmp(), "l.ndjson");
    const s = mk();
    const sp = spec({ FAKE_LOG: log, FAKE_WORDS: "2" });
    const win: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 12; i++) win.push({ role: i % 2 === 0 ? "user" : "assistant", content: `m${i}` });
    win.push({ role: "user", content: "cuối" });
    await collect(s.run(sp, turn(win)));
    await collect(s.run(sp, turn(win))); // cùng cửa sổ = tạo lại
    const users = lines(log).filter((l) => l.ev === "user").map((l) => l.content);
    expect(users).toHaveLength(2);
    expect(users[1]).toMatch(/^FULL:/);
  });
});

describe("createClaudeProvider: đường Live", () => {
  let cwd = "";
  beforeEach(() => { cwd = tmp(); });
  const prov = (env: Record<string, string>) => {
    const bin = { exe: process.execPath, prefixArgs: [FAKE], env };
    const p = createClaudeProvider({ settings: () => ({ timeoutSec: 20, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] } as never), cwd: () => cwd },
      { find: async () => bin as never, exec: async (_e, a) => (a.includes("--version") ? { code: 0, out: "2.1.348" } : { code: 0, out: '{"loggedIn":true}' }), liveStallMs: 8000 });
    return p;
  };
  it("req.live → tiến trình bền vững; không live → vẫn dùng đường cũ (một tiến trình mỗi lượt)", async () => {
    const log = join(tmp(), "l.ndjson");
    const p = prov({ FAKE_LOG: log });
    const ctl = new AbortController();
    const base = { convId: "c1", model: "", system: "S", signal: ctl.signal };
    const a = await collect(p.run({ ...base, messages: [{ role: "user", content: "một" }], live: "voice" }));
    expect(a.at(-1), JSON.stringify(a)).toMatchObject({ t: "done" });
    const b = await collect(p.run({ ...base, messages: [{ role: "user", content: "một" }, { role: "assistant", content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user", content: "hai" }], live: "voice" }));
    expect(b.at(-1)).toMatchObject({ t: "done" });
    expect(new Set(lines(log).map((l) => l.pid)).size).toBe(1);
    p.endLive?.();
  });
  it("không chọn model/effort → sonnet, medium (cả đường bền vững lẫn đường cũ); chọn tay thì theo đó", async () => {
    const log = join(tmp(), "l.ndjson");
    const p = prov({ FAKE_LOG: log });
    const base = { convId: "c1", system: "S", signal: new AbortController().signal, messages: [{ role: "user" as const, content: "một" }] };
    const argsOf = () => lines(log).filter((l) => l.ev === "start").map((l) => l.args as string[]);
    const after = (a: string[], flag: string) => a[a.indexOf(flag) + 1];
    await collect(p.run({ ...base, model: "", live: "voice" }));
    await collect(p.run({ ...base, model: "" }));
    for (const a of argsOf()) { expect(after(a, "--model")).toBe("sonnet"); expect(after(a, "--effort")).toBe("medium"); }
    await collect(p.run({ ...base, model: "opus", effort: "high" }));
    const last = argsOf().at(-1)!;
    expect([after(last, "--model"), after(last, "--effort")]).toEqual(["opus", "high"]);
    p.endLive?.(true);
  });
  it("gõ chữ và giọng nói mỗi bên một tiến trình; hết nói chuyện chỉ tắt bên giọng nói", async () => {
    const log = join(tmp(), "l.ndjson");
    const p = prov({ FAKE_LOG: log });
    const base = { convId: "c1", model: "", signal: new AbortController().signal, messages: [{ role: "user" as const, content: "một" }] };
    const next = [...base.messages, { role: "assistant" as const, content: "t1w0 t1w1 t1w2 t1w3" }, { role: "user" as const, content: "hai" }];
    await collect(p.run({ ...base, system: "GÕ", live: "text" }));
    await collect(p.run({ ...base, system: "NÓI", live: "voice" }));
    p.endLive?.();
    await collect(p.run({ ...base, messages: next, system: "GÕ", live: "text" }));
    expect(new Set(lines(log).map((l) => l.pid)).size).toBe(2);
    p.endLive?.(true);
  });
  it("CLI không hiểu cờ (thoát ngay) → lượt đó quay về đường cũ thay vì báo lỗi", async () => {
    const p = prov({ FAKE_STARTUP_EXIT: "2" });
    const evs = await collect(p.run({ convId: "c", model: "", system: "S", signal: new AbortController().signal, messages: [{ role: "user", content: "x" }], live: "voice" }));
    // Đường cũ cũng dùng CLI giả này nên cũng lỗi; điều cần kiểm: không treo, lỗi trả về đúng MỘT lần ở cuối.
    expect(evs.filter((e) => e.t === "error" || e.t === "done")).toHaveLength(1);
    expect(evs.filter((e) => e.t === "start")).toHaveLength(1);
  });
});
