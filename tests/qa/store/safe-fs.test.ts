import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { nodeOps, onRecovery, readJsonSafe, recentRecoveries, resetRecoveries, SafeWriteError, writeAtomic, writeJsonAtomic, type RecoveryEvent, type SafeFsOps } from "../../../src/main/safe-fs";
import { forAll, g } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 20261218);
const root = mkdtempSync(join(tmpdir(), "ai-qa-store-"));
let n = 0;
const fresh = () => { const d = join(root, `t${++n}`); mkdirSync(d, { recursive: true }); return join(d, "data.json"); };
const read = (f: string) => readFileSync(f, "utf8");
const sleepNone = () => {};
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });
beforeEach(() => resetRecoveries());
afterEach(() => resetRecoveries());

const A = { gen: 1, text: "bản A — Tiếng Việt ăâđêôơư", list: [1, 2, 3] };
const B = { gen: 2, text: "bản B — mới hơn, dài hơn một chút để cắt nhiều vị trí", list: [4, 5, 6, 7, 8, 9], nested: { k: "v", arr: [{ x: 1 }, { y: "z" }] } };

describe("writeAtomic", () => {
  it("ghi, không để lại .tmp, file chính đúng nội dung", () => {
    const f = fresh();
    writeJsonAtomic(f, A, { space: 2 });
    expect(read(f)).toBe(JSON.stringify(A, null, 2));
    expect(existsSync(`${f}.tmp`)).toBe(false);
    expect(existsSync(`${f}.bak`)).toBe(false); // lần ghi đầu chưa có gì để sao lưu
  });
  it("xoay .bak: sau lần ghi thứ hai .bak = bản trước", () => {
    const f = fresh();
    writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    expect(JSON.parse(read(f))).toEqual(B);
    expect(JSON.parse(read(`${f}.bak`))).toEqual(A);
    writeJsonAtomic(f, { gen: 3 });
    expect(JSON.parse(read(`${f}.bak`))).toEqual(B);
    expect(readdirSync(join(f, "..")).sort()).toEqual(["data.json", "data.json.bak"]);
  });
  it("KHÔNG xoay file chính đã hỏng vào .bak (bản sao lưu tốt không bị đè)", () => {
    const f = fresh();
    writeJsonAtomic(f, A); writeJsonAtomic(f, B); // main=B bak=A
    writeFileSync(f, '{"gen":2,"text":"cụt'); // main hỏng
    writeJsonAtomic(f, { gen: 3 }); // ghi tiếp mà chưa qua đọc-tự-sửa
    expect(JSON.parse(read(`${f}.bak`))).toEqual(A);
    expect(JSON.parse(read(f))).toEqual({ gen: 3 });
  });
  it("backup:false không tạo .bak; minIntervalMs chỉ xoay một lần trong khoảng", () => {
    const f = fresh();
    writeJsonAtomic(f, A, { backup: false }); writeJsonAtomic(f, B, { backup: false });
    expect(existsSync(`${f}.bak`)).toBe(false);
    const g2 = fresh(); let t = 1000;
    const o = { backup: { minIntervalMs: 60_000 }, now: () => t };
    writeJsonAtomic(g2, A, o); writeJsonAtomic(g2, B, o); // xoay: bak=A
    writeJsonAtomic(g2, { gen: 3 }, o); // trong khoảng: bak vẫn A
    expect(JSON.parse(read(`${g2}.bak`))).toEqual(A);
    t += 61_000; writeJsonAtomic(g2, { gen: 4 }, o); // quá khoảng: bak = bản trước (gen 3)
    expect(JSON.parse(read(`${g2}.bak`))).toEqual({ gen: 3 });
  });
  it("tạo thư mục cha còn thiếu; ghi nhị phân + existingCheck nonempty", () => {
    const f = join(root, `deep${++n}`, "a", "b", "blob.bin");
    writeAtomic(f, Buffer.from([1, 2, 3]), { existingCheck: "nonempty" });
    writeAtomic(f, Buffer.from([4, 5]), { existingCheck: "nonempty" });
    expect([...readFileSync(f)]).toEqual([4, 5]);
    expect([...readFileSync(`${f}.bak`)]).toEqual([1, 2, 3]);
  });
  it.skipIf(process.platform === "win32")("giữ quyền của file cũ (POSIX)", () => {
    const f = fresh();
    writeFileSync(f, "{}", { mode: 0o600 });
    writeJsonAtomic(f, A);
    expect(statSync(f).mode & 0o777).toBe(0o600);
  });
  it("giữ đường dẫn: file là liên kết tượng trưng → ghi vào đích thật, liên kết còn nguyên", () => {
    const real = fresh(), link = join(real, "..", "link.json");
    writeJsonAtomic(real, A);
    try { symlinkSync(real, link); } catch { return; } // Windows không có quyền tạo symlink: bỏ qua
    writeJsonAtomic(link, B);
    expect(JSON.parse(read(real))).toEqual(B);
    expect(JSON.parse(read(link))).toEqual(B);
    expect(JSON.parse(read(`${real}.bak`))).toEqual(A);
  });
});

describe("lỗi khi ghi: file chính giữ nguyên bản cũ", () => {
  const ioErr = (code: string) => Object.assign(new Error(`${code} giả lập`), { code });

  it("đổi tên bị khóa mãi (EPERM): ném SafeWriteError, file chính nguyên vẹn, .tmp đã dọn", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    const ops: SafeFsOps = { ...nodeOps, renameSync: (a, b) => { if (b === f) throw ioErr("EPERM"); nodeOps.renameSync(a, b); } };
    const sleeps: number[] = [];
    expect(() => writeJsonAtomic(f, B, { fs: ops, sleep: (ms) => sleeps.push(ms) })).toThrow(SafeWriteError);
    expect(JSON.parse(read(f))).toEqual(A);
    expect(existsSync(`${f}.tmp`)).toBe(false);
    expect(sleeps.length).toBe(4); // đã thử lại có chờ tăng dần
    expect(sleeps).toEqual([...sleeps].sort((x, y) => x - y));
    try { writeJsonAtomic(f, B, { fs: ops, sleep: sleepNone }); } catch (e) { expect(e).toMatchObject({ phase: "rename", code: "EPERM" }); }
  });
  it("khóa thoáng qua (EBUSY 2 lần rồi được): ghi thành công", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    let fails = 2;
    const ops: SafeFsOps = { ...nodeOps, renameSync: (a, b) => { if (b === f && fails-- > 0) throw ioErr("EBUSY"); nodeOps.renameSync(a, b); } };
    writeJsonAtomic(f, B, { fs: ops, sleep: sleepNone });
    expect(JSON.parse(read(f))).toEqual(B);
  });
  it("lỗi không thoáng qua (ENOSPC khi ghi tạm) không thử lại, file chính nguyên vẹn", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    let calls = 0;
    const ops: SafeFsOps = { ...nodeOps, writeFileSync: (p, d, o) => { calls++; if (p === `${f}.tmp`) { nodeOps.writeFileSync(p, String(d).slice(0, 5), o); throw ioErr("ENOSPC"); } nodeOps.writeFileSync(p, d, o); } };
    expect(() => writeJsonAtomic(f, B, { fs: ops })).toThrow(/ENOSPC/);
    expect(calls).toBe(1);
    expect(JSON.parse(read(f))).toEqual(A);
    expect(existsSync(`${f}.tmp`)).toBe(false);
  });
  it("đường dẫn file tạm không dùng được (là một THƯ MỤC): ném lỗi, file chính nguyên vẹn", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    mkdirSync(`${f}.tmp`);
    expect(() => writeJsonAtomic(f, B)).toThrow(SafeWriteError);
    expect(JSON.parse(read(f))).toEqual(A);
  });
  it("thư mục cha không tạo được (cha là một FILE): ném lỗi, không treo", () => {
    const blocker = fresh(); writeFileSync(blocker, "x");
    expect(() => writeJsonAtomic(join(blocker, "sub", "x.json"), A)).toThrow(SafeWriteError);
  });
  it("MỌI lần đổi tên đều lỗi: không để rác (.tmp, .bak.tmp), file chính nguyên vẹn", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    const ops: SafeFsOps = { ...nodeOps, renameSync: () => { throw ioErr("EXDEV"); } };
    expect(() => writeJsonAtomic(f, B, { fs: ops })).toThrow(SafeWriteError);
    expect(readdirSync(join(f, ".."))).toEqual(["data.json"]);
    expect(JSON.parse(read(f))).toEqual(A);
  });
  it("lỗi sao lưu (không chép được .bak) KHÔNG chặn việc lưu dữ liệu", () => {
    const f = fresh(); writeJsonAtomic(f, A);
    const ops: SafeFsOps = { ...nodeOps, copyFileSync: () => { throw ioErr("EACCES"); } };
    writeJsonAtomic(f, B, { fs: ops });
    expect(JSON.parse(read(f))).toEqual(B);
  });
});

describe("readJsonSafe: hỏng file", () => {
  const prepare = () => { const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B); return f; }; // main=B bak=A

  it("file tốt: đọc thẳng, không phát sự kiện", () => {
    const f = prepare();
    const r = readJsonSafe<typeof B>(f);
    expect(r).toMatchObject({ source: "main", restored: false, lost: false, fresh: false });
    expect(r.value).toEqual(B);
    expect(recentRecoveries()).toEqual([]);
  });
  it("không có file: cài mới (fresh), không phải sự cố; KHÔNG sống lại từ .bak dù còn .bak", () => {
    const f = fresh();
    expect(readJsonSafe(f)).toMatchObject({ fresh: true, value: undefined, lost: false, restored: false });
    writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    rmSync(f); // người dùng xóa file chính để đặt lại
    expect(readJsonSafe(f)).toMatchObject({ fresh: true, value: undefined, restored: false });
    expect(recentRecoveries()).toEqual([]);
  });

  it("CẮT CỤT Ở MỌI VỊ TRÍ BYTE của file chính → luôn ra bản B (nếu cụt vô hại) hoặc bản sao lưu A, không bao giờ rác/ném", () => {
    const f = prepare();
    const full = readFileSync(f);
    let restored = 0, intact = 0;
    for (let k = 0; k <= full.length; k++) {
      writeFileSync(f, full.subarray(0, k));
      writeFileSync(`${f}.bak`, JSON.stringify(A));
      rmSync(`${f}.corrupt`, { force: true });
      resetRecoveries();
      const r = readJsonSafe<Record<string, unknown>>(f);
      if (k === full.length) { expect(r.source).toBe("main"); expect(r.value).toEqual(B); intact++; continue; }
      expect(r.value, `cắt ${k}/${full.length}`).toEqual(A);
      expect(r).toMatchObject({ source: "bak", restored: true, lost: false });
      expect(r.event).toMatchObject({ kind: "restored", from: "bak" });
      expect(["empty", "truncated"]).toContain(r.event!.problem);
      // Tự sửa: file chính đã là bản hợp lệ, bản hỏng được giữ để cứu.
      expect(JSON.parse(read(f))).toEqual(A);
      expect(readFileSync(`${f}.corrupt`).equals(full.subarray(0, k))).toBe(true);
      restored++;
    }
    expect(restored).toBe(full.length);
    expect(intact).toBe(1);
  });
  it("cắt cụt ở mọi vị trí, KHÔNG có .bak → 'mất' (lost), file hỏng được cách ly, không ném", () => {
    const f = prepare(); const full = readFileSync(f);
    for (let k = 0; k < full.length; k++) {
      rmSync(`${f}.bak`, { force: true }); rmSync(`${f}.corrupt`, { force: true });
      writeFileSync(f, full.subarray(0, k)); resetRecoveries();
      const r = readJsonSafe(f);
      expect(r, `${k}`).toMatchObject({ value: undefined, lost: true, restored: false, source: "none" });
      expect(r.event).toMatchObject({ kind: "lost" });
      expect(existsSync(f)).toBe(false); // đã chuyển đi, lần lưu sau tạo file mới
      expect(readFileSync(`${f}.corrupt`).equals(full.subarray(0, k))).toBe(true);
    }
  });
  it("JSON sai cú pháp, sai kiểu, rỗng, toàn NUL, chỉ BOM, rác nhị phân → khôi phục từ .bak", () => {
    const cases: Array<[string, Buffer | string, string]> = [
      ["sai cú pháp", '{"gen": 2, text: oops}', "syntax"],
      ["rỗng", "", "empty"], ["toàn NUL", Buffer.alloc(64), "empty"], ["chỉ BOM", "\ufeff", "empty"],
      ["rác nhị phân", Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x81, 0x7d]), "syntax"],
      ["hai tài liệu nối nhau", JSON.stringify(B) + JSON.stringify(B), "syntax"],
    ];
    for (const [name, content, problem] of cases) {
      const f = prepare(); writeFileSync(f, content);
      const r = readJsonSafe(f);
      expect(r.value, name).toEqual(A); expect(r.event?.problem, name).toBe(problem);
    }
  });
  it("sai hình dạng (shape) cũng được coi là hỏng và khôi phục", () => {
    const f = prepare(); writeFileSync(f, JSON.stringify({ gen: "không phải số" }));
    const shape = (v: unknown) => (v && typeof (v as { gen?: unknown }).gen === "number" ? (v as typeof A) : undefined);
    const r = readJsonSafe<typeof A>(f, { shape });
    expect(r.value).toEqual(A); expect(r.event?.problem).toBe("shape");
  });
  it("BOM ở đầu file tốt: đọc bình thường, không phát sự cố", () => {
    const f = fresh(); writeFileSync(f, "\ufeff" + JSON.stringify(B));
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B });
    expect(recentRecoveries()).toEqual([]);
  });
  it("NUL cuối file (mất điện trên NTFS) sau tài liệu đầy đủ: vẫn đọc được", () => {
    const f = fresh(); writeFileSync(f, Buffer.concat([Buffer.from(JSON.stringify(B)), Buffer.alloc(40)]));
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B });
  });
  it("file chính hỏng + .tmp hợp lệ (mới hơn .bak) → dùng .tmp", () => {
    const f = prepare();
    writeFileSync(f, "{ cụt"); writeFileSync(`${f}.tmp`, JSON.stringify({ gen: 99 }));
    const r = readJsonSafe(f);
    expect(r).toMatchObject({ source: "tmp", value: { gen: 99 }, restored: true });
    expect(JSON.parse(read(f))).toEqual({ gen: 99 });
  });
  it(".tmp cụt + file chính tốt: bỏ qua .tmp", () => {
    const f = prepare(); writeFileSync(`${f}.tmp`, '{"gen": 5, "te');
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B });
  });
  it("quá lớn (maxBytes) = hỏng, không đọc vào RAM", () => {
    const f = prepare(); writeFileSync(f, JSON.stringify({ big: "x".repeat(5000) }));
    const r = readJsonSafe(f, { maxBytes: 1000 });
    expect(r.value).toEqual(A); expect(r.event?.problem).toBe("too-large");
  });
  it("tên file cách ly và tắt cách ly tùy store", () => {
    const f = prepare(); writeFileSync(f, "{");
    const r = readJsonSafe(f, { quarantine: (file, now) => `${file}.corrupt-${now}`, now: () => 1234 });
    expect(r.quarantinedTo).toBe(`${f}.corrupt-1234`);
    const f2 = prepare(); writeFileSync(f2, "{");
    expect(readJsonSafe(f2, { quarantine: false }).quarantinedTo).toBeUndefined();
    expect(existsSync(`${f2}.corrupt`)).toBe(false);
    expect(JSON.parse(read(f2))).toEqual(A); // vẫn tự sửa
  });
  it("repair:false không đụng file chính", () => {
    const f = prepare(); writeFileSync(f, "{");
    expect(readJsonSafe(f, { repair: false }).value).toEqual(A);
    expect(read(f)).toBe("{");
  });
  it("báo qua callback và bộ nghe toàn cục (kể cả sự cố xảy ra trước khi đăng ký)", () => {
    const f = prepare(); writeFileSync(f, "");
    const got: RecoveryEvent[] = [];
    readJsonSafe(f, { label: "Cài đặt", onRecover: (e) => got.push(e) });
    const late: RecoveryEvent[] = [];
    const off = onRecovery((e) => late.push(e)); // đăng ký SAU
    expect(got).toHaveLength(1); expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ label: "Cài đặt", kind: "restored", from: "bak", problem: "empty" });
    expect(JSON.stringify(late[0])).not.toContain("bản B"); // không chứa nội dung
    off();
  });
  it("bộ nhớ sự cố giới hạn 20 và callback lỗi không làm hỏng việc đọc", () => {
    for (let i = 0; i < 25; i++) { const f = prepare(); writeFileSync(f, "{"); readJsonSafe(f, { onRecover: () => { throw new Error("boom"); } }); }
    expect(recentRecoveries()).toHaveLength(20);
  });
});

describe("readJsonSafe: file bị khóa/không đọc được", () => {
  const ioErr = (code: string) => Object.assign(new Error(code), { code });
  it("main bị khóa (EBUSY) nhưng không hỏng: thử lại; hết lần → dùng .bak trong bộ nhớ, KHÔNG cách ly, KHÔNG ghi đè", () => {
    const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    const before = read(f);
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f) throw ioErr("EBUSY"); return nodeOps.readFileSync(p, e); } };
    const sleeps: number[] = [];
    const r = readJsonSafe(f, { fs: ops, sleep: (ms) => sleeps.push(ms) });
    expect(r).toMatchObject({ unreadable: true, value: A, source: "bak", restored: true });
    expect(sleeps.length).toBe(2);
    expect(read(f)).toBe(before); expect(existsSync(`${f}.corrupt`)).toBe(false);
  });
  it("khóa thoáng qua khi đọc: thử lại thành công, đọc đúng file chính", () => {
    const f = fresh(); writeJsonAtomic(f, B);
    let fails = 1;
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f && fails-- > 0) throw ioErr("EPERM"); return nodeOps.readFileSync(p, e); } };
    expect(readJsonSafe(f, { fs: ops, sleep: sleepNone })).toMatchObject({ source: "main", value: B, unreadable: false });
  });
  it("main bị khóa và không có .bak: value trống nhưng KHÔNG báo 'mất' và không xóa gì", () => {
    const f = fresh(); writeJsonAtomic(f, B);
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f) throw ioErr("EACCES"); return nodeOps.readFileSync(p, e); } };
    const r = readJsonSafe(f, { fs: ops, sleep: sleepNone });
    expect(r).toMatchObject({ unreadable: true, value: undefined, lost: false });
    expect(JSON.parse(read(f))).toEqual(B);
  });
});

describe("thuộc tính (hạt giống cố định): mọi dãy ghi + một lần hỏng ngẫu nhiên", () => {
  it("đọc lại luôn ra MỘT trong các bản đã ghi (không rác), hoặc trống khi không có bản sao lưu; không bao giờ ném", async () => {
    const doc = g.record({ n: g.int(0, 1_000_000), s: g.string(30), a: g.array(g.int(0, 99), 0, 8) });
    await forAll(g.record({ docs: g.array(doc, 2, 5), cut: g.int(0, 100), mode: g.oneOf("cut", "garbage", "empty", "bom-cut", "none") }), (c) => {
      const f = fresh();
      for (const d of c.docs) writeJsonAtomic(f, d);
      const full = readFileSync(f);
      const prev = c.docs[c.docs.length - 2]!, last = c.docs[c.docs.length - 1]!;
      if (c.mode === "cut") writeFileSync(f, full.subarray(0, Math.floor((full.length * c.cut) / 101)));
      else if (c.mode === "garbage") writeFileSync(f, Buffer.concat([full.subarray(0, Math.floor(full.length / 2)), Buffer.from([0, 0, 0xff, 0x7b])]));
      else if (c.mode === "empty") writeFileSync(f, "");
      else if (c.mode === "bom-cut") writeFileSync(f, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), full.subarray(0, Math.floor((full.length * c.cut) / 101))]));
      const r = readJsonSafe<unknown>(f);
      const ok = JSON.stringify(r.value) === JSON.stringify(last) || JSON.stringify(r.value) === JSON.stringify(prev);
      if (!ok) throw new Error(`đọc ra giá trị không thuộc các bản đã ghi (mode=${c.mode})`);
      // Sau khi tự sửa, file chính phải đọc lại được ngay và cho cùng giá trị.
      const again = readJsonSafe<unknown>(f);
      if (again.source !== "main" || JSON.stringify(again.value) !== JSON.stringify(r.value)) throw new Error("tự sửa không bền");
    }, { seed: SEED, runs: 120 });
  });
});

describe("chết giữa chừng (tiến trình con thật bị kill theo PID)", () => {
  const req = createRequire(import.meta.url);
  const work = mkdtempSync(join(tmpdir(), "ai-qa-store-child-"));
  const bundle = join(work, "child.cjs");
  beforeAll(() => {
    const { buildSync } = req("esbuild") as typeof import("esbuild");
    buildSync({ entryPoints: [join(__dirname, "safe-fs-child.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: bundle, external: ["node:*"], logLevel: "silent" });
  });
  afterAll(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows */ } });

  /** Chạy con; khi nó in READY thì kill. Trả mã thoát. Có hạn thời gian cứng. */
  function runAndKill(step: string, file: string, data: string): Promise<{ ready: boolean; killed: boolean }> {
    return new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [bundle, step, file, data], { stdio: ["ignore", "pipe", "pipe"] });
      let ready = false, out = "", killed = false;
      const timer = setTimeout(() => { p.kill(); reject(new Error(`tiến trình con quá hạn: ${out}`)); }, 60_000);
      p.stdout.on("data", (b: Buffer) => { out += b.toString(); if (!ready && out.includes("READY")) { ready = true; killed = p.kill(); } });
      p.on("exit", () => { clearTimeout(timer); resolve({ ready, killed }); });
      p.on("error", reject);
    });
  }

  it("chết SAU khi ghi tạm, TRƯỚC khi đổi tên: file chính vẫn là bản cũ nguyên vẹn; .tmp đầy đủ", async () => {
    const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    const NEW = JSON.stringify({ gen: 3, text: "bản mới, chưa kịp đổi tên" });
    const r = await runAndKill("before-rename", f, NEW);
    expect(r).toEqual({ ready: true, killed: true });
    expect(JSON.parse(read(f))).toEqual(B); // không nửa nọ nửa kia
    expect(read(`${f}.tmp`)).toBe(NEW); // đủ dữ liệu, nhưng chưa được "cam kết"
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B, restored: false }); // bản chưa cam kết bị bỏ qua
    // Lần ghi kế tiếp dọn sạch dấu vết.
    writeJsonAtomic(f, { gen: 4 });
    expect(existsSync(`${f}.tmp`)).toBe(false);
  });
  it("chết khi đang ghi dở file tạm (nửa chừng): file chính nguyên vẹn, .tmp cụt bị bỏ qua", async () => {
    const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    const r = await runAndKill("half-tmp", f, JSON.stringify({ gen: 3, text: "x".repeat(200) }));
    expect(r.ready).toBe(true);
    expect(JSON.parse(read(f))).toEqual(B);
    expect(readFileSync(`${f}.tmp`).length).toBeGreaterThan(10);
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B });
  });
  it("chết ngay sau khi xoay .bak, trước khi đổi tên: .bak = bản cũ hợp lệ, file chính vẫn đọc được", async () => {
    const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    const r = await runAndKill("after-bak", f, JSON.stringify({ gen: 3 }));
    expect(r.ready).toBe(true);
    expect(JSON.parse(read(`${f}.bak`))).toEqual(B);
    expect(readJsonSafe(f)).toMatchObject({ source: "main", value: B });
  });
  it("chết giữa chừng RỒI file chính cũng hỏng: khôi phục từ .tmp đầy đủ (bản dở dang mới nhất)", async () => {
    const f = fresh(); writeJsonAtomic(f, A); writeJsonAtomic(f, B);
    const NEW = { gen: 3, text: "mới nhất" };
    await runAndKill("before-rename", f, JSON.stringify(NEW));
    writeFileSync(f, readFileSync(f).subarray(0, 20)); // ổ đĩa làm hỏng file chính
    expect(readJsonSafe(f)).toMatchObject({ source: "tmp", value: NEW, restored: true });
  });
});

describe("tệp bị khóa lúc đọc rồi mới ghi: không được đè mất dữ liệu cũ", () => {
  const ioErr = (code: string) => Object.assign(new Error(code), { code });
  it("đọc lúc khởi động bị khóa, sau đó khóa nhả và kho ghi dữ liệu mới → bản cũ được giữ lại cạnh đó và báo Sức khỏe", () => {
    const f = fresh(); writeJsonAtomic(f, B); let locked = true;
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f && locked) throw ioErr("EBUSY"); return nodeOps.readFileSync(p, e); } };
    resetRecoveries();
    expect(readJsonSafe(f, { fs: ops, label: "remind", sleep: sleepNone }).value).toBeUndefined();
    expect(recentRecoveries()).toEqual([]);
    locked = false;
    writeJsonAtomic(f, A, { fs: ops, backup: false });
    const kept = recentRecoveries().at(-1)!;
    expect(kept).toMatchObject({ label: "remind", kind: "lost", problem: "unreadable" });
    expect(JSON.parse(read(kept.quarantinedTo!))).toEqual(B); expect(JSON.parse(read(f))).toEqual(A);
    writeJsonAtomic(f, B, { fs: ops, backup: false });
    expect(recentRecoveries()).toHaveLength(1); // chỉ giữ một lần
  });
  it("tới lúc ghi vẫn không chép được bản cũ → ném lỗi, tệp cũ nguyên vẹn", () => {
    const f = fresh(); writeJsonAtomic(f, B);
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f) throw ioErr("EBUSY"); return nodeOps.readFileSync(p, e); }, copyFileSync: (a, b) => { if (a === f) throw ioErr("EBUSY"); nodeOps.copyFileSync!(a, b); } };
    readJsonSafe(f, { fs: ops, sleep: sleepNone });
    expect(() => writeJsonAtomic(f, A, { fs: ops, sleep: sleepNone })).toThrow();
    expect(JSON.parse(read(f))).toEqual(B); expect(existsSync(`${f}.tmp`)).toBe(false);
  });
  it("đọc lại được trước khi ghi → ghi bình thường, không sinh bản thừa", () => {
    const f = fresh(); writeJsonAtomic(f, B); let locked = true;
    const ops: SafeFsOps = { ...nodeOps, readFileSync: (p, e) => { if (p === f && locked) throw ioErr("EBUSY"); return nodeOps.readFileSync(p, e); } };
    resetRecoveries();
    readJsonSafe(f, { fs: ops, sleep: sleepNone }); locked = false;
    expect(readJsonSafe(f, { fs: ops, sleep: sleepNone }).value).toEqual(B);
    writeJsonAtomic(f, A, { fs: ops }); expect(recentRecoveries()).toEqual([]);
  });
});
