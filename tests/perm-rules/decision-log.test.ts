import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DANGER_CATEGORIES, DEFAULT_LOG_KEEP_DAYS, type DecisionLogEntry } from "../../src/core/agent-types";
import { createDecisionLog, type LogInput } from "../../src/main/permrules/decision-log";
import { clock, DAY, faultyFs, NOW, tmp, useTmpCleanup } from "./helpers";

useTmpCleanup();
const e = (over: Partial<LogInput> = {}): LogInput => ({ agent: "claude", sessionId: "s1", project: "app", tool: "Bash", command: "npm test", result: "allow", by: "island", ...over });
const mk = (dir = tmp(), o: Partial<Parameters<typeof createDecisionLog>[0]> = {}) => {
  const c = clock();
  return { dir, c, log: createDecisionLog({ dir: join(dir, "perm-log"), keepDays: 30, enabled: true, now: c, ...o }) };
};
const raw = (dir: string) => readdirSync(join(dir, "perm-log")).map((f) => readFileSync(join(dir, "perm-log", f), "utf8")).join("\n");

/** Bộ bí mật mẫu: không giá trị nào được xuất hiện trong file nhật ký. */
const SECRETS = [
  "sk-abcdefghijklmnopqrstuvwx1234", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", "AKIAIOSFODNN7EXAMPLE", "xoxb-1234567890-abcdefghij", "AIzaSyA1234567890abcdefghijklmnopqrstu",
  "glpat-abcdefghijklmnopqrst", "hunter2hunter2", "Bearer eyJhbGciOiJIUzI1NiJ9abcdef", "supersecretvalue99",
];
const CMDS = [
  `curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9abcdef" https://api.x/y`, "export OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwx1234 && run", "git clone https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/a/b",
  "aws configure set aws_access_key_id AKIAIOSFODNN7EXAMPLE", "slack --token xoxb-1234567890-abcdefghij", "GOOGLE_KEY=AIzaSyA1234567890abcdefghijklmnopqrstu node x.js", "glab auth --token glpat-abcdefghijklmnopqrst",
  "mysql -u root -phunter2hunter2 db", "deploy --password=supersecretvalue99", "echo password: hunter2hunter2",
  "cat > k.pem <<'EOF'\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\nVJTUt9Us8cKjMzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNb\n-----END PRIVATE KEY-----\nEOF",
];

describe("decision-log: che bí mật và cắt", () => {
  it.each(CMDS)("lệnh có bí mật không lọt vào file: %s", (cmd) => {
    const { dir, log } = mk();
    const out = log.append(e({ command: cmd, project: cmd, env: cmd, sessionId: cmd, tool: cmd, ruleId: cmd }));
    expect(out).not.toBeNull();
    const text = raw(dir);
    for (const s of SECRETS) expect(text, s).not.toContain(s);
    expect(text).not.toContain("MIIEvQIBADANBgkq");
    expect(text).not.toContain("VJTUt9Us8cKjMzEf");
    expect(JSON.stringify(log.query())).not.toMatch(/hunter2hunter2|supersecretvalue99/);
  });
  it("lệnh ≤ 400 ký tự (có dấu …), gộp khoảng trắng và xuống dòng; mỗi mục đúng một dòng ndjson", () => {
    const { dir, log } = mk();
    log.append(e({ command: "echo " + "x".repeat(2000) }));
    log.append(e({ command: "a\nb\n\tc" }));
    const lines = raw(dir).split("\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    const [a, b] = lines.map((l) => JSON.parse(l) as DecisionLogEntry);
    expect(a!.command.length).toBeLessThanOrEqual(400); expect(a!.command.endsWith("…")).toBe(true);
    expect(b!.command).toBe("a b c");
  });
  it("trường ngoài hợp đồng bị loại / dòng không hợp lệ bị từ chối", () => {
    const { log } = mk();
    expect(log.append(e({ result: "bogus" as never }))).toBeNull();
    expect(log.append(e({ by: "hacker" as never }))).toBeNull();
    expect(log.append(e({ agent: "skynet" as never }))).toBeNull();
    const ok = log.append(e({ danger: ["mass-delete", "bogus" as never, "mass-delete", "read-secret"], ruleId: "r1", env: "WSL: Ubuntu" }))!;
    expect(ok.danger).toEqual(["mass-delete", "read-secret"]);
    expect(ok).toMatchObject({ ruleId: "r1", env: "WSL: Ubuntu", result: "allow", by: "island", agent: "claude" });
    expect(DANGER_CATEGORIES).toContain(ok.danger[0]);
    expect(typeof ok.id).toBe("string"); expect(ok.ts).toBe(NOW);
  });
  it("id/ts do người gọi đặt được (ts hữu hạn)", () => {
    const { log } = mk();
    expect(log.append(e({ id: "fixed", ts: 123 }))).toMatchObject({ id: "fixed", ts: 123 });
    expect(log.append(e({ ts: NaN }))!.ts).toBe(NOW);
  });
});

describe("decision-log: bật/tắt, lỗi ghi", () => {
  it("tắt → không ghi, không tạo file; bật/tắt động theo hàm", () => {
    let on = false;
    const { dir, log } = mk(tmp(), { enabled: () => on });
    expect(log.append(e())).toBeNull();
    expect(existsSync(join(dir, "perm-log"))).toBe(false);
    on = true;
    expect(log.append(e())).not.toBeNull();
    on = false;
    expect(log.append(e())).toBeNull();
    expect(log.query()).toHaveLength(1);
  });
  it("lỗi ghi không ném, trả null, lastError; hồi phục khi hết lỗi", () => {
    let fail = true;
    const { log } = mk(tmp(), { fs: faultyFs({ appendFileSync: () => fail }) });
    expect(() => log.append(e())).not.toThrow();
    expect(log.append(e())).toBeNull();
    expect(log.lastError()).toMatch(/lỗi giả/);
    fail = false;
    expect(log.append(e())).not.toBeNull();
    expect(log.lastError()).toBeNull();
  });
  it("mọi thao tác đọc/xóa/xuất chịu lỗi fs (không ném)", () => {
    const { dir, log } = mk(tmp());
    log.append(e());
    const bad = createDecisionLog({ dir: join(dir, "perm-log"), keepDays: 30, enabled: true, now: clock(), fs: faultyFs({ readFileSync: () => true, unlinkSync: () => true, writeFileSync: () => true, mkdirSync: () => true }) });
    expect(() => bad.query()).not.toThrow();
    expect(bad.query()).toEqual([]);
    expect(() => bad.clear()).not.toThrow();
    expect(() => bad.prune()).not.toThrow();
    expect(bad.exportTo(join(dir, "x.json")).ok).toBe(false);
  });
  it("dòng hỏng trong file bị bỏ qua khi đọc", () => {
    const { dir, log } = mk();
    log.append(e({ command: "một" }));
    appendFileSync(join(dir, "perm-log", "decisions.ndjson"), "không phải json\n{\"ts\":1}\n\n");
    log.append(e({ command: "hai" }));
    expect(log.query().map((x) => x.command)).toEqual(["hai", "một"]);
  });
});

describe("decision-log: query", () => {
  it("mới nhất trước; lọc result/agent; before phân trang; limit", () => {
    const { log, c } = mk();
    const t = (i: number) => { c.set(NOW + i * 1000); };
    t(1); log.append(e({ command: "c1", result: "allow", agent: "claude" }));
    t(2); log.append(e({ command: "c2", result: "deny", agent: "codex" }));
    t(3); log.append(e({ command: "c3", result: "auto-rule", by: "rule", agent: "claude" }));
    t(4); log.append(e({ command: "c4", result: "terminal", by: "terminal", agent: "codex" }));
    expect(log.query().map((x) => x.command)).toEqual(["c4", "c3", "c2", "c1"]);
    expect(log.query({ result: "deny" }).map((x) => x.command)).toEqual(["c2"]);
    expect(log.query({ agent: "claude" }).map((x) => x.command)).toEqual(["c3", "c1"]);
    expect(log.query({ agent: "codex", result: "terminal" }).map((x) => x.command)).toEqual(["c4"]);
    expect(log.query({ limit: 2 }).map((x) => x.command)).toEqual(["c4", "c3"]);
    expect(log.query({ limit: 2, before: NOW + 3000 }).map((x) => x.command)).toEqual(["c2", "c1"]);
    expect(log.query({ before: NOW }).length).toBe(0);
    expect(log.query({ limit: 0 }).length).toBe(4);
    expect(log.query({ limit: -5 }).length).toBe(4);
    expect(log.query({ limit: 99999 }).length).toBe(4);
  });
  it("cùng mốc thời gian: dòng ghi sau xếp trước", () => {
    const { log } = mk();
    for (const n of ["a", "b", "c"]) log.append(e({ command: n }));
    expect(log.query().map((x) => x.command)).toEqual(["c", "b", "a"]);
  });
});

describe("decision-log: xoay file và trần dung lượng", () => {
  it("tổng dung lượng không vượt trần; dòng mới nhất luôn còn; không mất dòng giữa hai lần xoay liền nhau", () => {
    const { dir, log, c } = mk(tmp(), { maxBytes: 8192 });
    for (let i = 0; i < 400; i++) { c.advance(10); log.append(e({ command: `lệnh số ${i} ${"x".repeat(60)}` })); }
    const d = join(dir, "perm-log");
    const files = readdirSync(d).sort();
    expect(files).toEqual(["decisions.1.ndjson", "decisions.ndjson"]);
    const total = files.reduce((s, f) => s + statSync(join(d, f)).size, 0);
    expect(total).toBeLessThanOrEqual(8192 + 400);
    const q = log.query({ limit: 1000 });
    expect(q[0]!.command).toContain("lệnh số 399");
    expect(q.length).toBeGreaterThan(15);
    // liên tục: các dòng còn lại là một đoạn liền kề cuối cùng
    const nums = q.map((x) => Number(/số (\d+)/.exec(x.command)![1])).reverse();
    expect(nums).toEqual(Array.from({ length: nums.length }, (_, i) => 399 - nums.length + 1 + i));
  });
  it("mở lại sau khi đã có file lớn vẫn xoay đúng (kích thước đọc từ đĩa)", () => {
    const dir = tmp();
    const a = mk(dir, { maxBytes: 4096 });
    for (let i = 0; i < 20; i++) a.log.append(e({ command: "x".repeat(100) }));
    const b = createDecisionLog({ dir: join(dir, "perm-log"), keepDays: 30, enabled: true, now: a.c, maxBytes: 4096 });
    for (let i = 0; i < 60; i++) b.append(e({ command: "y".repeat(100) }));
    const d = join(dir, "perm-log");
    expect(readdirSync(d).reduce((s, f) => s + statSync(join(d, f)).size, 0)).toBeLessThanOrEqual(4096 + 400);
  });
});

describe("decision-log: prune theo keepDays", () => {
  it("bỏ dòng quá 30 ngày (cả file xoay), giữ dòng mới; xóa file rỗng", () => {
    const { dir, log, c } = mk();
    c.set(NOW - 40 * DAY); log.append(e({ command: "cũ 40" }));
    c.set(NOW - 31 * DAY); log.append(e({ command: "cũ 31" }));
    c.set(NOW - 29 * DAY); log.append(e({ command: "mới 29" }));
    c.set(NOW); log.append(e({ command: "mới 0" }));
    expect(log.prune()).toBe(2);
    expect(log.query().map((x) => x.command)).toEqual(["mới 0", "mới 29"]);
    c.set(NOW + 100 * DAY);
    expect(log.prune()).toBe(2);
    expect(existsSync(join(dir, "perm-log", "decisions.ndjson"))).toBe(false);
    expect(log.query()).toEqual([]);
  });
  it("keepDays theo hàm; giá trị lạ → mặc định 30", () => {
    let k = 1;
    const { log, c } = mk(tmp(), { keepDays: () => k });
    c.set(NOW - 2 * DAY); log.append(e({ command: "hai ngày" }));
    c.set(NOW);
    expect(log.prune()).toBe(1);
    const b = mk(tmp(), { keepDays: NaN });
    b.c.set(NOW - 20 * DAY); b.log.append(e({ command: "20 ngày" })); b.c.set(NOW);
    expect(b.log.prune()).toBe(0);
    expect(DEFAULT_LOG_KEEP_DAYS).toBe(30);
    k = 5;
  });
  it("append tự prune tối đa mỗi 6 giờ (không cần timer)", () => {
    const { log, c } = mk();
    c.set(NOW - 40 * DAY); log.append(e({ command: "cũ" }));
    c.set(NOW + 1000); log.append(e({ command: "chưa tới 6 giờ" }));
    expect(log.query().map((x) => x.command)).toEqual(["chưa tới 6 giờ", "cũ"]);
    c.set(NOW + 7 * 3_600_000); log.append(e({ command: "mới" }));
    expect(log.query().map((x) => x.command)).toEqual(["mới", "chưa tới 6 giờ"]);
  });
});

describe("decision-log: xuất và xóa", () => {
  it("exportTo: JSON có phiên bản, tăng dần theo thời gian, ghi nguyên tử, không bí mật", () => {
    const { dir, log, c } = mk();
    c.set(NOW + 1); log.append(e({ command: "một password=hunter2hunter2" }));
    c.set(NOW + 2); log.append(e({ command: "hai", result: "deny" }));
    c.set(NOW + 9);
    const out = join(dir, "export", "nhat-ky.json");
    const r = log.exportTo(out);
    expect(r).toEqual({ ok: true, path: out, count: 2 });
    const j = JSON.parse(readFileSync(out, "utf8"));
    expect(j).toMatchObject({ version: 1, exportedAt: NOW + 9, count: 2 });
    expect(j.entries.map((x: DecisionLogEntry) => x.command)).toEqual([expect.stringContaining("một"), "hai"]);
    expect(readFileSync(out, "utf8")).not.toContain("hunter2hunter2");
    expect(readdirSync(join(dir, "export"))).toEqual(["nhat-ky.json"]);
  });
  it("exportTo thất bại trả ok:false, không ném", () => {
    const { log } = mk();
    log.append(e());
    const r = log.exportTo("Z:\\không\\tồn\\tại\\\0\\x.json");
    expect(r.ok).toBe(false); expect(typeof r.error).toBe("string");
  });
  it("clear xóa hết, trả số dòng; ghi tiếp được", () => {
    const { dir, log } = mk();
    for (let i = 0; i < 5; i++) log.append(e());
    expect(log.clear()).toBe(5);
    expect(log.query()).toEqual([]);
    expect(readdirSync(join(dir, "perm-log"))).toEqual([]);
    expect(log.clear()).toBe(0);
    expect(log.append(e())).not.toBeNull();
    expect(log.query()).toHaveLength(1);
  });
  it("ghi tay vào file bằng dữ liệu lạ không làm query ném", () => {
    const { dir, log } = mk();
    log.append(e());
    writeFileSync(join(dir, "perm-log", "decisions.1.ndjson"), "\u0000\u0001garbage\n[1,2]\nnull\n");
    expect(() => log.query()).not.toThrow();
    expect(log.query()).toHaveLength(1);
  });
});
