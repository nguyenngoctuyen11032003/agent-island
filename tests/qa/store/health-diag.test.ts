// Gói chẩn đoán phải KHÔNG chứa bí mật. Token giả sinh ngẫu nhiên LÚC CHẠY (hạt giống cố định → xác định), không gõ chuỗi giống khóa thật vào mã nguồn.
import { describe, expect, it } from "vitest";
import { buildDiagnostics, buildSnapshot, diagFileName, evaluate, mkScrub, scrubString, type DiagInput } from "../../../src/core/health-diag";
import { forAll, g, makeRng, type Rng } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 20261218);
const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const rs = (r: Rng, n: number, alpha = ALNUM) => Array.from({ length: n }, () => alpha[r.int(0, alpha.length - 1)]).join("");
const UP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Mỗi phần tử: [tên định dạng, hàm sinh chuỗi bí mật (phần cần biến mất)]. */
const FORMATS: Array<[string, (r: Rng) => string]> = [
  ["sk", (r) => `sk-${rs(r, 40)}`],
  ["aws", (r) => `AKIA${rs(r, 16, UP)}`],
  ["github", (r) => `ghp_${rs(r, 36)}`],
  ["slack", (r) => `xoxb-${rs(r, 12, "0123456789")}-${rs(r, 24)}`],
  ["jwt", (r) => `eyJ${rs(r, 20)}.${rs(r, 30)}.${rs(r, 22)}`],
  ["google", (r) => `AIza${rs(r, 35)}`],
  ["opaque-b64", (r) => `${rs(r, 60)}`],
];

function seeds(r: Rng) { return FORMATS.map(([name, f]) => ({ name, value: f(r) })); }

const APP = { version: "1.2.3", electron: "45.0.0", chrome: "140.0.0", node: "24.0.0", platform: "win32", osRelease: "10.0.26300", arch: "x64", locale: "vi", uptimeSec: 100.7, totalMemMB: 16000, freeMemMB: 5000.4 };
const HOME = "C:\\Users\\Nguyen Van Tester";

function input(r: Rng, over: Partial<DiagInput> = {}) {
  const S = seeds(r);
  const by = Object.fromEntries(S.map((x) => [x.name, x.value]));
  const pw = `pw${rs(r, 14)}`;
  const email = `${rs(r, 8, "abcdefghijklmnop")}@example.test`;
  const dbPass = `db${rs(r, 16)}`;
  const forbidden = [...S.map((x) => x.value), pw, email, dbPass];
  const config = {
    language: "vi", port: 47631, hotkey: "Ctrl+Alt+K", sound: true, modules: { agents: true, calendar: false },
    apiKey: by.sk, // tên khóa nhạy cảm → bỏ giá trị
    assistant: { token: by.github, model: "x", nested: { clientSecret: by.google } },
    note: `ghi chú có chứa ${by.sk} giữa câu`, // khóa vô hại, giá trị chứa bí mật
    urls: [`https://example.test/hook?token=${by.opaque}`, `postgres://admin:${dbPass}@db.example.test/app`],
    [`khóa-${by.aws}`]: "tên khóa chứa bí mật",
    homeDir: `${HOME}\\AppData\\Roaming\\Agent Island`,
  };
  const logs = [{ name: "main.log", lines: [
    `2026-12-18T10:00:00Z INFO start dir=${HOME}\\AppData`,
    `2026-12-18T10:00:01Z WARN Authorization: Bearer ${by.jwt}`,
    `2026-12-18T10:00:02Z ERROR login failed password=${pw} user ${email}`,
    `2026-12-18T10:00:03Z INFO key ${by["opaque-b64"]} used by Nguyen Van Tester at ${HOME}`,
    `2026-12-18T10:00:04Z INFO slack ${by.slack}`,
    `2026-12-18T10:00:05Z INFO aws ${by.aws} google ${by.google}`,
  ] }];
  const i: DiagInput = {
    generatedAt: Date.UTC(2026, 11, 18), app: APP, config, logs, homes: [HOME, "C:/Users/Nguyen Van Tester"], userName: "Nguyen Van Tester",
    modules: [{ id: "agents", status: "error", error: `cannot connect with ${by.sk} at ${HOME}\\x`, busyMsPerMin: 12.34, permissions: ["net"] }],
    sources: [{ id: "gmail", label: "Gmail", status: "needs-auth", reason: "token-expired", message: `token ${by.github} hết hạn` }],
    processes: [{ pid: 10, type: "Browser", workingSetMB: 70.26, cpuPercent: 0.2 }, { pid: 11, type: "Tab", workingSetMB: 55.5, cpuPercent: 0.1, idleWakeups: 1.2 }],
    fps: 59.9, recoveries: [{ at: 1, label: "settings", kind: "restored", from: "bak", problem: "truncated" }], ...over,
  };
  return { i, forbidden, by };
}

describe("buildDiagnostics: không rò bí mật", () => {
  it("gieo token giả vào cấu hình/log/lỗi/nguồn → gói KHÔNG chứa (kể cả dạng JSON đã escape), vẫn là JSON hợp lệ", () => {
    const { i, forbidden } = input(makeRng(SEED));
    const b = buildDiagnostics(i);
    const doc = JSON.parse(b.json); // hợp lệ
    expect(doc.schema).toBe("agent-island-diagnostics");
    for (const f of forbidden) {
      expect(b.json, `rò: ${f.slice(0, 6)}…`).not.toContain(f);
      expect(b.json).not.toContain(JSON.stringify(f).slice(1, -1));
    }
    expect(b.json).not.toContain("Nguyen Van Tester");
    expect(b.json.toLowerCase()).not.toContain("c:\\\\users\\\\nguyen");
    expect(b.redaction.strings).toBeGreaterThan(5);
    expect(b.redaction.droppedKeys).toBeGreaterThanOrEqual(3);
    expect(b.redaction.byKind["api-key"]).toBeGreaterThan(0);
  });
  it("vẫn giữ thông tin chẩn đoán có ích (phiên bản, cấu hình vô hại, số đo, trạng thái nguồn, sự cố khôi phục dữ liệu)", () => {
    const { i } = input(makeRng(SEED + 1));
    const doc = JSON.parse(buildDiagnostics(i).json);
    expect(doc.app).toMatchObject({ version: "1.2.3", electron: "45.0.0", platform: "win32", osRelease: "10.0.26300", uptimeSec: 100 });
    expect(doc.config).toMatchObject({ language: "vi", port: 47631, hotkey: "Ctrl+Alt+K", sound: true, modules: { agents: true, calendar: false } });
    expect(doc.config.apiKey).toBe("[đã che]");
    expect(doc.config.assistant.nested.clientSecret).toBe("[đã che]");
    expect(doc.performance.processes.map((p: { pid: number }) => p.pid)).toEqual([10, 11]); // sắp theo RAM giảm dần
    expect(doc.performance.totalWorkingSetMB).toBe(125.8);
    expect(doc.performance.modules[0]).toMatchObject({ id: "agents", status: "error", busyMsPerMin: 12.3 });
    expect(doc.sources[0]).toMatchObject({ id: "gmail", status: "needs-auth", reason: "token-expired" });
    expect(doc.dataRecoveries[0]).toMatchObject({ label: "settings", kind: "restored", from: "bak" });
    expect(doc.logs[0].lines[0]).toContain("~"); // home rút gọn
    expect(doc.alerts.map((a: { id: string }) => a.id)).toEqual(expect.arrayContaining(["module-error", "source-needs-auth", "data-recovered"]));
  });
  it("THUỘC TÍNH: bí mật (đủ các định dạng) chèn ở vị trí ngẫu nhiên trong văn bản ngẫu nhiên, ở log/cấu hình/tên khóa/lỗi → không bao giờ có trong gói", async () => {
    await forAll(g.record({ pre: g.string(30), post: g.string(30), fmt: g.int(0, FORMATS.length - 1), where: g.int(0, 3), s: g.int(1, 1_000_000) }), (c) => {
      const r = makeRng(c.s);
      const secret = FORMATS[c.fmt]![1](r);
      const text = `${c.pre} ${secret} ${c.post}`;
      const base: DiagInput = { generatedAt: 1, app: APP };
      const i: DiagInput = c.where === 0 ? { ...base, logs: [{ name: "l", lines: [text] }] }
        : c.where === 1 ? { ...base, config: { note: text } }
        : c.where === 2 ? { ...base, config: { [text]: 1 } }
        : { ...base, modules: [{ id: "m", status: "error", error: text, busyMsPerMin: 1, permissions: [] }] };
      const out = buildDiagnostics(i).json;
      if (out.includes(secret)) throw new Error(`rò định dạng ${FORMATS[c.fmt]![0]} ở chỗ ${c.where}`);
      JSON.parse(out);
    }, { seed: SEED, runs: 300 });
  });
  it("ĐO: tỉ lệ che của gói trên 1.400 bí mật giả (7 định dạng × 200 mẫu) = 100%", () => {
    const r = makeRng(SEED + 7);
    let total = 0, leaked = 0;
    const perFmt: Record<string, number> = {};
    for (const [name, f] of FORMATS) {
      for (let n = 0; n < 200; n++) {
        const secret = f(r); total++;
        const c = mkScrub({ generatedAt: 1, app: APP });
        const out = scrubString(`dòng log ${rs(r, 5)}: giá trị ${secret}; tiếp ${rs(r, 5)}`, c, 2000);
        if (out.includes(secret)) { leaked++; perFmt[name] = (perFmt[name] ?? 0) + 1; }
      }
    }
    expect({ total, leaked, perFmt }).toEqual({ total: 1400, leaked: 0, perFmt: {} });
  });
  it("khối PEM khóa riêng, chuỗi kết nối DB, email, số điện thoại bị che", () => {
    const body = rs(makeRng(SEED), 64);
    const pem = `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
    const phone = "0912345678";
    const out = buildDiagnostics({ generatedAt: 1, app: APP, logs: [{ name: "l", lines: [pem.replace(/\n/g, " "), `call ${phone} mail a.b@example.test`] }] }).json;
    expect(out).not.toContain(body); expect(out).not.toContain(phone); expect(out).not.toContain("a.b@example.test");
  });
  it("đối tượng vòng, lồng rất sâu, rất nhiều khóa, hàm/BigInt: không treo, không ném, có giới hạn", () => {
    const cyc: Record<string, unknown> = { a: 1 }; cyc.self = cyc;
    let deep: unknown = "đáy"; for (let k = 0; k < 500; k++) deep = { d: deep };
    const many = Object.fromEntries(Array.from({ length: 5000 }, (_, k) => [`k${k}`, k]));
    const t0 = Date.now();
    const b = buildDiagnostics({ generatedAt: 1, app: APP, config: { cyc, deep, many, f: () => 1, big: BigInt(5) } });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(JSON.parse(b.json).config.many).toBeDefined();
    expect(Object.keys(JSON.parse(b.json).config.many).length).toBeLessThanOrEqual(200);
  });
  it("nhật ký rất lớn bị cắt (giữ phần mới nhất), gói ≤ ~1,5 MB, báo truncated", () => {
    const lines = Array.from({ length: 5000 }, (_, k) => `dòng ${k} ${"x".repeat(1000)}`);
    const b = buildDiagnostics({ generatedAt: 1, app: APP, logs: [{ name: "main.log", lines }, { name: "main.log.1", lines }] });
    expect(b.bytes).toBeLessThanOrEqual(1_500_000);
    expect(b.truncated).toBe(true);
    const doc = JSON.parse(b.json);
    expect(doc.logs[0].lines.at(-1)).toContain("dòng 4999");
  });
  it("chuỗi 300 KB không làm chậm đáng kể", () => {
    const t0 = Date.now();
    scrubString("a ".repeat(150_000), mkScrub({ generatedAt: 1, app: APP }), 600);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe("buildSnapshot / evaluate", () => {
  it("làm sạch số (NaN/âm/Infinity → 0), cắt số lượng, sắp theo RAM; UUID không bị che nhầm", () => {
    const uuid = "123e4567-e89b-42d3-a456-426614174000";
    const s = buildSnapshot({ generatedAt: 5, app: APP, fps: Number.NaN,
      processes: [{ pid: -1, type: "GPU", workingSetMB: Number.NaN, cpuPercent: -5 }, { pid: 2, type: "Browser", workingSetMB: 80, cpuPercent: Infinity }],
      sources: [{ id: uuid, label: "x", status: "ok" }] });
    expect(s.processes.map((p) => [p.pid, p.workingSetMB, p.cpuPercent])).toEqual([[2, 80, 0], [0, 0, 0]]);
    expect(s.fps).toBeUndefined();
    expect(s.sources[0]!.id).toBe(uuid);
  });
  it("evaluate: vượt ngân sách RAM 150 MB → cảnh báo; gấp đôi → 'bad'; nhiều tiến trình; fps thấp; không có gì → rỗng", () => {
    const base = { processes: [], totalWorkingSetMB: 100, modules: [], sources: [], recoveries: [], fps: 60 };
    expect(evaluate(base)).toEqual([]);
    expect(evaluate({ ...base, totalWorkingSetMB: 160 })[0]).toMatchObject({ id: "ram-total", level: "warn", limit: 150 });
    expect(evaluate({ ...base, totalWorkingSetMB: 400 })[0]).toMatchObject({ id: "ram-total", level: "bad" });
    expect(evaluate({ ...base, processes: Array.from({ length: 6 }, (_, k) => ({ pid: k, type: "x", workingSetMB: 1, cpuPercent: 0 })) }).map((a) => a.id)).toEqual(["process-count"]);
    expect(evaluate({ ...base, fps: 12 })[0]).toMatchObject({ id: "fps-low" });
    expect(evaluate({ ...base, recoveries: [{ at: 1, label: "tasks", kind: "lost", problem: "empty" }] })[0]).toMatchObject({ id: "data-lost", level: "bad", subject: "tasks" });
  });
  it("tên file gợi ý chỉ có ngày", () => { expect(diagFileName(Date.UTC(2026, 11, 18, 13, 45))).toBe("agent-island-chan-doan-2026-12-18.json"); });
});
