import { appendFileSync, mkdirSync, mkdtempSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClaudeLocalScanner, CodexLocalScanner, claudeLogFiles, codexLogFiles } from "../../src/adapters/quota-scan";
import { DAY_MS, HOUR_MS } from "../../src/core/quota-local";
import { CANARY, claudeLine, claudeUserLine, codexChatLine, codexLine } from "./fixtures";

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "qa-scan-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

const age = (f: string, ms: number) => utimesSync(f, new Date(NOW - ms), new Date(NOW - ms));
const nl = (...l: string[]) => l.join("\n") + "\n";
const proj = (name = "D--Code-app") => { const d = join(root, "projects", name); mkdirSync(d, { recursive: true }); return d; };
const cl = (id: string, at: number, input = 10, output = 5) => claudeLine({ at, id, input, output });

describe("ClaudeLocalScanner", () => {
  it("cộng token của các tệp trong 7 ngày; bỏ tệp cũ hơn 7 ngày và dòng không phải assistant", async () => {
    const d = proj();
    writeFileSync(join(d, "a.jsonl"), nl(cl("msg_a00001", NOW - HOUR_MS), claudeUserLine(NOW - HOUR_MS), cl("msg_a00002", NOW - 2 * HOUR_MS)));
    writeFileSync(join(d, "old.jsonl"), nl(cl("msg_o00001", NOW - 9 * DAY_MS)));
    age(join(d, "old.jsonl"), 9 * DAY_MS);
    age(join(d, "a.jsonl"), 0);
    const s = new ClaudeLocalScanner(root);
    expect(await s.tick(NOW)).toMatchObject({ more: false, files: 1 });
    expect(s.summary(NOW, NOW - DAY_MS).h5).toBe(30);
    expect(s.summary(NOW).d7).toBe(30);
  });

  it("TĂNG DẦN: lần sau chỉ đọc phần mới (đếm byte), không cộng lại; dòng cuối ghi dở để dành", async () => {
    const d = proj();
    const f = join(d, "s.jsonl");
    const l1 = cl("msg_i00001", NOW - HOUR_MS), l2 = cl("msg_i00002", NOW - HOUR_MS / 2);
    writeFileSync(f, nl(l1));
    const s = new ClaudeLocalScanner(root);
    const r1 = await s.tick(NOW);
    expect(r1.bytes).toBe(Buffer.byteLength(l1) + 1);
    expect(s.summary(NOW).d7).toBe(15);
    expect((await s.tick(NOW)).bytes).toBe(0); // không đổi → không đọc gì
    appendFileSync(f, l2.slice(0, 80)); // đang ghi dở
    expect((await s.tick(NOW)).bytes).toBe(0);
    expect(s.summary(NOW).d7).toBe(15);
    appendFileSync(f, l2.slice(80) + "\n"); // ghi xong
    const r3 = await s.tick(NOW);
    expect(r3.bytes).toBe(Buffer.byteLength(l2) + 1);
    expect(s.summary(NOW).d7).toBe(30);
  });

  it("dòng hỏng/cắt dở ở giữa không làm hỏng các dòng còn lại; CRLF vẫn đọc được", async () => {
    const d = proj();
    writeFileSync(join(d, "x.jsonl"), [cl("msg_c00001", NOW - 1000), '{"type":"assistant","message":{"usage":{"input_tokens":5', "rác", "", cl("msg_c00002", NOW - 500)].join("\r\n") + "\r\n");
    const s = new ClaudeLocalScanner(root);
    await s.tick(NOW);
    expect(s.summary(NOW).d7).toBe(30);
  });

  it("tệp bị cắt ngắn (ghi lại): tính lại từ đầu, không cộng trùng", async () => {
    const d = proj();
    const f = join(d, "t.jsonl");
    writeFileSync(f, nl(cl("msg_t00001", NOW - HOUR_MS), cl("msg_t00002", NOW - HOUR_MS)));
    const s = new ClaudeLocalScanner(root);
    await s.tick(NOW);
    expect(s.summary(NOW).d7).toBe(30);
    truncateSync(f, 0);
    writeFileSync(f, nl(cl("msg_t00003", NOW - HOUR_MS)));
    await s.tick(NOW); // phát hiện ngắn đi → xóa
    await s.tick(NOW); // đọc lại
    expect(s.summary(NOW).d7).toBe(15);
  });

  it("TỆP LỚN: ngân sách byte mỗi lượt giới hạn việc đọc (more=true), gọi tiếp tới khi xong, kết quả đủ", async () => {
    const d = proj();
    const lines: string[] = [];
    for (let i = 0; i < 4000; i++) lines.push(cl(`msg_b${String(i).padStart(6, "0")}`, NOW - HOUR_MS, 1, 1));
    writeFileSync(join(d, "big.jsonl"), nl(...lines));
    const s = new ClaudeLocalScanner(root, { budgetBytes: 256 * 1024, chunk: 64 * 1024 });
    let ticks = 0, more = true;
    while (more && ticks < 200) { const r = await s.tick(NOW); more = r.more; ticks++; }
    expect(ticks).toBeGreaterThan(2);
    expect(s.summary(NOW).d7).toBe(4000 * 2);
  });

  it("tệp quá lớn (> maxFileBytes): chỉ đọc phần đuôi, bỏ dòng đầu bị cắt giữa chừng", async () => {
    const d = proj();
    const lines: string[] = [];
    for (let i = 0; i < 400; i++) lines.push(cl(`msg_h${String(i).padStart(6, "0")}`, NOW - HOUR_MS, 1, 1));
    const text = nl(...lines);
    writeFileSync(join(d, "huge.jsonl"), text);
    const lineBytes = Buffer.byteLength(lines[0]!) + 1;
    const s = new ClaudeLocalScanner(root, { maxFileBytes: lineBytes * 100 + 50 });
    await s.tick(NOW);
    const total = s.summary(NOW).d7 / 2;
    expect(total).toBeGreaterThanOrEqual(99);
    expect(total).toBeLessThanOrEqual(101);
  });

  it("dòng khổng lồ (> 8 MB) bị nhảy qua mà các dòng sau vẫn được tính", async () => {
    const d = proj();
    const huge = claudeLine({ at: NOW - 1000, id: "msg_huge01", content: "y".repeat(9 * 1024 * 1024) });
    writeFileSync(join(d, "g.jsonl"), nl(cl("msg_g00001", NOW - 1000), huge, cl("msg_g00002", NOW - 900)));
    const s = new ClaudeLocalScanner(root, { budgetBytes: 64 * 1024 * 1024 });
    let more = true;
    for (let i = 0; i < 20 && more; i++) more = (await s.tick(NOW)).more;
    expect(s.summary(NOW).d7).toBe(30);
  });

  it("thư mục subagents của phiên đang hoạt động được đọc; thư mục khác không phải .jsonl bị bỏ", async () => {
    const d = proj();
    writeFileSync(join(d, "sess1.jsonl"), nl(cl("msg_p00001", NOW - 1000)));
    mkdirSync(join(d, "sess1", "subagents"), { recursive: true });
    writeFileSync(join(d, "sess1", "subagents", "agent-1.jsonl"), nl(cl("msg_p00002", NOW - 900)));
    writeFileSync(join(d, "sess1", "subagents", "ghi-chu.txt"), nl(cl("msg_p00003", NOW - 900)));
    mkdirSync(join(d, "memory"), { recursive: true });
    writeFileSync(join(d, "memory", "m.jsonl"), nl(cl("msg_p00004", NOW - 900)));
    const files = await claudeLogFiles(root, Date.now());
    expect(files.map((f) => f.slice(root.length).replace(/\\/g, "/")).sort()).toEqual(["/projects/D--Code-app/sess1.jsonl", "/projects/D--Code-app/sess1/subagents/agent-1.jsonl"]);
  });

  it("thiếu thư mục ~/.claude/projects: không ném, kết quả 0", async () => {
    const s = new ClaudeLocalScanner(join(root, "khong-co"));
    expect(await s.tick(NOW)).toMatchObject({ more: false, files: 0 });
    expect(s.summary(NOW).d7).toBe(0);
  });

  it("QUA NỬA ĐÊM: cùng dữ liệu đã quét, 'hôm nay' đổi theo giờ hỏi mà không cần quét lại", async () => {
    const d = proj();
    const ev = Date.UTC(2026, 11, 18, 23, 58, 0);
    writeFileSync(join(d, "m.jsonl"), nl(cl("msg_m00001", ev)));
    const s = new ClaudeLocalScanner(root);
    const before = ev + 60_000;
    await s.tick(before);
    expect(s.summary(before, Date.UTC(2026, 11, 18)).today).toBe(15);
    const after = Date.UTC(2026, 11, 19, 0, 10, 0);
    expect(s.summary(after, Date.UTC(2026, 11, 19)).today).toBe(0);
    expect(s.summary(after, Date.UTC(2026, 11, 19)).h5).toBe(15);
  });

  it("QUYỀN RIÊNG TƯ: kết quả không chứa dấu vết nội dung hội thoại", async () => {
    const d = proj();
    writeFileSync(join(d, "p.jsonl"), nl(cl("msg_v00001", NOW - 1000), claudeUserLine(NOW - 900)));
    const s = new ClaudeLocalScanner(root);
    await s.tick(NOW);
    const all = JSON.stringify([s.summary(NOW), s.last, s]);
    expect(all).not.toContain(CANARY);
    expect(all).not.toContain("hỏi");
  });
});

describe("CodexLocalScanner", () => {
  const day = (y: string, m: string, d: string) => { const p = join(root, "sessions", y, m, d); mkdirSync(p, { recursive: true }); return p; };

  it("cộng phần tăng của total_token_usage theo thời điểm, bỏ bản ghi phát lại và dòng hội thoại", async () => {
    const p = day("2026", "12", "18");
    writeFileSync(join(p, "rollout-a.jsonl"), nl(codexChatLine(NOW - 3 * HOUR_MS), codexLine({ at: NOW - 3 * HOUR_MS, total: 1000 }), codexLine({ at: NOW - 3 * HOUR_MS + 5, total: 1000 }), codexLine({ at: NOW - HOUR_MS, total: 2500 })));
    const s = new CodexLocalScanner(root);
    await s.tick(NOW);
    const r = s.summary(NOW, NOW - 6 * HOUR_MS);
    expect(r.today).toBe(2500);
    expect(r.h5).toBe(2500);
    expect(JSON.stringify([r, s])).not.toContain(CANARY);
  });

  it("nhiều tệp: tổng của từng tệp (mỗi tệp một mốc tích lũy riêng)", async () => {
    const p = day("2026", "12", "18");
    writeFileSync(join(p, "rollout-a.jsonl"), nl(codexLine({ at: NOW - HOUR_MS, total: 100 })));
    writeFileSync(join(p, "rollout-b.jsonl"), nl(codexLine({ at: NOW - HOUR_MS, total: 700 })));
    const s = new CodexLocalScanner(root);
    await s.tick(NOW);
    expect(s.summary(NOW).d7).toBe(800);
  });

  it("phiên bắt đầu hôm qua nhưng còn ghi hôm nay: token hôm nay chỉ tính phần phát sinh sau 0 giờ", async () => {
    const p = day("2026", "12", "17");
    const midnight = Date.UTC(2026, 11, 18, 0, 0, 0);
    writeFileSync(join(p, "rollout-night.jsonl"), nl(codexLine({ at: midnight - 60_000, total: 4000 }), codexLine({ at: midnight + 60_000, total: 4600 })));
    const s = new CodexLocalScanner(root);
    await s.tick(NOW);
    const r = s.summary(NOW, midnight);
    expect(r.today).toBe(600);
    expect(r.d7).toBe(4600);
  });

  it("tăng dần và tệp bị ghi lại", async () => {
    const p = day("2026", "12", "18");
    const f = join(p, "rollout-i.jsonl");
    writeFileSync(f, nl(codexLine({ at: NOW - HOUR_MS, total: 1000 })));
    const s = new CodexLocalScanner(root);
    await s.tick(NOW);
    appendFileSync(f, nl(codexLine({ at: NOW - 1000, total: 1400 })));
    const r = await s.tick(NOW);
    expect(r.bytes).toBeLessThan(400);
    expect(s.summary(NOW).d7).toBe(1400);
    writeFileSync(f, nl(codexLine({ at: NOW - 500, total: 300 })));
    await s.tick(NOW); await s.tick(NOW);
    expect(s.summary(NOW).d7).toBe(300);
  });

  it("chỉ liệt kê vài ngày gần nhất và tệp sửa trong 7 ngày (không quét cả cây)", async () => {
    for (let i = 0; i < 20; i++) { const d = day("2026", "11", String(i + 1).padStart(2, "0")); writeFileSync(join(d, "rollout-x.jsonl"), nl(codexLine({ at: NOW - 40 * DAY_MS, total: 1 }))); }
    const p = day("2026", "12", "18");
    writeFileSync(join(p, "rollout-new.jsonl"), "");
    const files = await codexLogFiles(root, Date.now(), 9);
    expect(files.length).toBeLessThanOrEqual(10);
  });

  it("không có thư mục sessions: không ném", async () => {
    const s = new CodexLocalScanner(join(root, "khong-co"));
    expect(await s.tick(NOW)).toMatchObject({ files: 0 });
  });
});
