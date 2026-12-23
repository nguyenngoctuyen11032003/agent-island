// Transcript: đếm token không hụt, tên phiên không vỡ chữ, và dấu vết "lượt đã dừng" khi hook không báo (Esc, từ chối ở terminal, mất Stop).
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CodexLocalScanner } from "../../src/adapters/quota-scan";
import { TranscriptReader, turnHint } from "../../src/adapters/transcript";
import { codexLineDelta } from "../../src/core/quota-local";
import { reduce } from "../../src/core/reducer";
import type { Session } from "../../src/core/types";
import { ev, run } from "../roster/replay";

let dir = "", file = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "tr-sau-")); file = join(dir, "t.jsonl"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const T0 = 1_700_000_000_000;
const iso = (t: number) => new Date(t).toISOString();
const row = (o: object) => JSON.stringify(o) + "\n";
const usage = (id: string, input: number, out: number, extra: object = {}, at = T0) => row({ type: "assistant", timestamp: iso(at), message: { id, role: "assistant", usage: { input_tokens: input, output_tokens: out }, ...extra } });
const cut = (at: number, text = "[Request interrupted by user]", extra: object = {}) => row({ type: "user", timestamp: iso(at), message: { role: "user", content: [{ type: "text", text }] }, ...extra });
const read = () => new TranscriptReader().read(file)!;

describe("đếm token của phiên", () => {
  it("một tin nhắn ghi nhiều dòng, số token LỚN DẦN (dòng đầu mới có vài token ra): lấy số cuối, không lấy số đầu", () => {
    writeFileSync(file, usage("m1", 100, 2) + usage("m1", 100, 250) + usage("m1", 100, 900) + usage("m2", 50, 10));
    expect(read().tokens).toBe(100 + 900 + 60);
  });
  it("đọc tăng dần cho cùng kết quả với đọc một lần", () => {
    const r = new TranscriptReader();
    writeFileSync(file, usage("m1", 100, 2)); r.read(file);
    appendFileSync(file, usage("m1", 100, 900)); r.read(file);
    appendFileSync(file, usage("m1", 100, 900));
    expect(r.read(file)!.tokens).toBe(1000);
  });
  it("tệp bị ghi lại (ngắn hơn): đếm lại từ đầu", () => {
    const r = new TranscriptReader();
    writeFileSync(file, usage("m1", 100, 900) + cut(T0)); r.read(file);
    truncateSync(file, 0); r.read(file);
    writeFileSync(file, usage("m9", 1, 1));
    expect(r.read(file)).toEqual({ tokens: 2 });
  });
  it("chữ có dấu bị cắt đôi ở ranh giới khối đọc không thành ký tự lạ", () => {
    writeFileSync(file, row({ type: "ai-title", aiTitle: "Sửa lỗi đăng nhập ở Hà Nội ệ" }));
    for (let n = 1; n < 60; n++) {
      const r = new TranscriptReader();
      let last = r.read(file, { maxBytes: n });
      for (let i = 0; i < 80; i++) last = r.read(file, { maxBytes: n });
      expect(last!.title, `khối ${n} byte`).toBe("Sửa lỗi đăng nhập ở Hà Nội ệ");
    }
  });
});

describe("dấu vết lượt đã dừng", () => {
  it("đọc mốc ngắt (chuỗi hoặc khối chữ), bỏ qua nhánh phụ và câu người dùng tự gõ có nhắc tới", () => {
    writeFileSync(file, cut(T0 + 1000)); expect(read().interruptedAt).toBe(T0 + 1000);
    writeFileSync(file, cut(T0 + 2000, "[Request interrupted by user for tool use]")); expect(read().interruptedAt).toBe(T0 + 2000);
    writeFileSync(file, row({ type: "user", timestamp: iso(T0 + 3000), message: { role: "user", content: "[Request interrupted by user]" } })); expect(read().interruptedAt).toBe(T0 + 3000);
    writeFileSync(file, cut(T0, undefined, { isSidechain: true }) + cut(T0, "Vì sao hiện [Request interrupted by user] vậy?")); expect(read().interruptedAt).toBeUndefined();
  });
  it("lượt kết thúc bình thường (stop_reason end_turn) kèm đuôi câu trả lời; lượt mới gọi công cụ thì dấu cũ hết hiệu lực", () => {
    const end = usage("m1", 1, 5, { stop_reason: "end_turn", content: [{ type: "text", text: "Xong. Bạn có muốn tôi commit không?" }] }, T0 + 5000);
    writeFileSync(file, end);
    expect(read()).toMatchObject({ turnEndAt: T0 + 5000, turnEndText: "Xong. Bạn có muốn tôi commit không?" });
    writeFileSync(file, end + usage("m2", 1, 5, { stop_reason: "tool_use", content: [] }, T0 + 9000));
    expect(read().turnEndAt).toBeUndefined();
  });
  it("mới đọc được một phần tệp lớn (hết ngân sách): chưa kết luận gì từ phần đầu", () => {
    const end = usage("m1", 1, 5, { stop_reason: "end_turn", content: [{ type: "text", text: "Xong." }] }, T0 + 5000);
    writeFileSync(file, end + usage("m2", 1, 5, { stop_reason: "tool_use", content: [] }, T0 + 9000));
    const r = new TranscriptReader();
    expect(r.read(file, { maxBytes: Buffer.byteLength(end) })).toEqual({ tokens: 6 });
    expect(r.read(file)).toEqual({ tokens: 12 });
  });
  it("Codex: turn_aborted và task_complete trong rollout", () => {
    writeFileSync(file, row({ timestamp: iso(T0 + 1000), type: "event_msg", payload: { type: "turn_aborted", reason: "interrupted" } })); expect(read().interruptedAt).toBe(T0 + 1000);
    writeFileSync(file, row({ timestamp: iso(T0 + 2000), type: "event_msg", payload: { type: "task_complete", last_agent_message: "Đã xong." } })); expect(read()).toMatchObject({ turnEndAt: T0 + 2000, turnEndText: "Đã xong." });
  });
});

describe("turnHint: suy ra sự kiện hook bị thiếu", () => {
  const busy = () => run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Bash", toolUseId: "b" })]);
  const apply = (s: Session, t: Parameters<typeof turnHint>[1], now: number) => { const e = turnHint(s, t, now); return e ? reduce(s, e) : s; };
  it("Esc giữa chừng: phiên hết 'đang chạy' ở lần quét kế tiếp, không kẹt tới khi đóng cửa sổ", () => {
    const s = apply(busy(), { tokens: 0, interruptedAt: T0 + 30_000 }, T0 + 40_000);
    expect(s.state).toBe("idle");
    expect(s.timeline.some((t) => t.open)).toBe(false);
    expect(turnHint(s, { tokens: 0, interruptedAt: T0 + 30_000 }, T0 + 60_000)).toBeNull(); // không lặp
  });
  it("từ chối quyền ở terminal: hết 'Cần bạn'", () => {
    const w = reduce(busy(), ev("notification", T0 + 2000, { notificationType: "permission_prompt", message: "Claude needs your permission to use Bash" }));
    expect(apply(w, { tokens: 0, interruptedAt: T0 + 8000 }, T0 + 20_000).state).toBe("idle");
  });
  it("lần ngắt CŨ không đụng lượt mới; công cụ chạy sau mốc ngắt thì không phải đã dừng", () => {
    const next = reduce(reduce(busy(), ev("interrupt", T0 + 5000)), ev("prompt", T0 + 6000));
    expect(turnHint(next, { tokens: 0, interruptedAt: T0 + 5000 }, T0 + 9000)).toBeNull();
    const later = reduce(busy(), ev("tool_start", T0 + 50_000, { toolName: "Read", toolUseId: "r" }));
    expect(turnHint(later, { tokens: 0, interruptedAt: T0 + 30_000 }, T0 + 60_000)).toBeNull();
  });
  it("island đang giữ yêu cầu quyền, hoặc agent phụ đang chờ: không suy đoán", () => {
    const w = reduce(busy(), ev("notification", T0 + 2000, { notificationType: "permission_prompt", message: "Xin quyền: Bash" }));
    expect(turnHint({ ...w, waitingPerm: 7 }, { tokens: 0, interruptedAt: T0 + 8000 }, T0 + 20_000)).toBeNull();
    expect(turnHint({ ...w, waitingAgentId: "a" }, { tokens: 0, interruptedAt: T0 + 8000 }, T0 + 20_000)).toBeNull();
  });
  it("mất hook Stop: sau thời gian chờ mới kết luận 'xong', giữ câu hỏi của agent; Stop thật tới sau không báo lần hai", () => {
    const s = reduce(busy(), ev("tool_end", T0 + 4000, { toolName: "Bash", toolUseId: "b", ok: true }));
    const t = { tokens: 0, turnEndAt: T0 + 9000, turnEndText: "Bạn có muốn tôi commit không?" };
    expect(turnHint(s, t, T0 + 20_000)).toBeNull(); // Stop có thể còn trên đường
    const d = apply(s, t, T0 + 9000 + 60_000);
    expect(d).toMatchObject({ state: "done", doneAt: T0 + 9000, followUp: { kind: "question" } });
    expect(turnHint(d, t, T0 + 200_000)).toBeNull();
    const real = reduce(d, ev("turn_stop", T0 + 9100, { followUp: d.followUp }));
    expect(real).toMatchObject({ state: "done", followUp: { kind: "question" } }); // done → done: không có lần chuyển trạng thái thứ hai để báo
  });
  it("có công cụ hoặc prompt mới hơn mốc xong: không kết luận xong", () => {
    expect(turnHint(run([ev("prompt", T0), ev("tool_start", T0 + 9500, { toolName: "Bash", toolUseId: "b" })]), { tokens: 0, turnEndAt: T0 + 9000 }, T0 + 100_000)).toBeNull();
    expect(turnHint(run([ev("prompt", T0), ev("turn_stop", T0 + 10), ev("prompt", T0 + 20_000)]), { tokens: 0, turnEndAt: T0 + 9000 }, T0 + 100_000)).toBeNull();
  });
});

describe("mất Stop sau khi từ chối một lệnh ở terminal", () => {
  it("lệnh bị từ chối không có hook đóng: câu trả lời cuối ghi SAU nó chứng tỏ lượt đã xong", () => {
    const s = run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Bash", toolUseId: "b" })]);
    expect(turnHint(s, { tokens: 0, turnEndAt: T0 + 9000 }, T0 + 100_000)).toMatchObject({ type: "turn_stop" });
    expect(turnHint(s, { tokens: 0, turnEndAt: T0 + 9000 }, T0 + 20_000)).toBeNull(); // Stop có thể còn trên đường
  });
});

describe("token Codex khi tệp quá lớn, chỉ đọc phần đuôi", () => {
  const rec = (total: number, last?: number) => JSON.stringify({ timestamp: iso(T0), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: total }, ...(last !== undefined ? { last_token_usage: { total_tokens: last } } : {}) } } });
  it("bộ quét thật: tệp vượt trần thì bản ghi đầu chỉ cộng phần của lượt đó, không cộng cả phần không đọc", async () => {
    const home = mkdtempSync(join(tmpdir(), "cdx-")), d = new Date(), p2 = (n: number) => String(n).padStart(2, "0");
    const day = join(home, "sessions", String(d.getFullYear()), p2(d.getMonth() + 1), p2(d.getDate())); mkdirSync(day, { recursive: true });
    const row = (total: number, last: number) => rec(total, last).replace(iso(T0), new Date().toISOString());
    writeFileSync(join(day, "rollout-a.jsonl"), [row(480_000, 480_000), "x".repeat(20_000), row(500_000, 20_000), row(530_000, 30_000)].join("\n") + "\n");
    const today = async (maxFileBytes: number) => { const s = new CodexLocalScanner(home, { maxFileBytes }); for (let i = 0; i < 20 && (await s.tick(Date.now())).more; i++); return s.summary().d7; };
    try { expect(await today(4000)).toBe(50_000); expect(await today(1 << 20)).toBe(530_000); } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it("đọc từ đuôi: bản ghi đầu lấy last_token_usage; đọc từ đầu tệp thì lấy tổng", () => {
    expect(codexLineDelta(rec(500_000, 20_000), { total: 0 })?.tokens).toBe(500_000);
    const p = { total: 0, tail: true };
    expect(codexLineDelta(rec(500_000, 20_000), p)?.tokens).toBe(20_000);
    expect(codexLineDelta(rec(530_000, 30_000), p)?.tokens).toBe(30_000);
  });
  it("tệp bình thường và bản ghi không có last_token_usage: như cũ", () => {
    expect(codexLineDelta(rec(900, 900), { total: 0 })?.tokens).toBe(900);
    expect(codexLineDelta(rec(900), { total: 0 })?.tokens).toBe(900);
  });
});
