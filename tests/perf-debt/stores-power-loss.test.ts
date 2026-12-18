// Nợ Gói 11 → perf-debt (việc 5): các kho từng ghi không nguyên tử/không fsync nay đi qua safe-fs. Mất điện giả lập tại MỌI thao tác ghi.
import * as nodeFs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { StoredPhoneDevice } from "../../src/core/pairing";
import { createLaSecretStore, type LaSecretBox } from "../../src/main/la/secrets";
import { createFilePairingStore } from "../../src/main/phone/store";
import { fileSecretFiles } from "../../src/main/phone/tls";
import { resetRecoveries } from "../../src/main/safe-fs";
import { openStudyStore, STUDY_FILE, type StudyFs } from "../../src/main/study/store";
import { crashAt, forEachCrashPoint, PowerLoss } from "./crash-fs";

const root = mkdtempSync(join(tmpdir(), "ai-perfdebt-"));
let n = 0;
const fresh = () => { const d = join(root, `t${++n}`); mkdirSync(d, { recursive: true }); return d; };
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });
beforeEach(() => resetRecoveries());

const box: LaSecretBox = { available: () => true, encrypt: (s) => `enc:${s}`, decrypt: (b) => String(b).slice(4) };
const KEY = "la.obs.password";
const noLeftovers = (dir: string) => readdirSync(dir).filter((f) => /\.(bak|corrupt.*)$/.test(f));

describe("la/secrets: ghi nguyên tử, KHÔNG .bak/.corrupt", () => {
  it("mất điện tại mọi thao tác ghi: đọc lại ra đúng bản cũ HOẶC bản mới, không bao giờ rỗng/cụt, không có .bak", () => {
    let dir = "", file = "";
    const points = forEachCrashPoint(
      () => { dir = fresh(); file = join(dir, "la-secrets.json"); createLaSecretStore(box, file).set(KEY, "cu"); },
      (fs) => { createLaSecretStore(box, file, fs).set(KEY, "moi"); },
      (k, tear) => {
        const v = createLaSecretStore(box, file).get(KEY);
        expect(["cu", "moi"], `k=${k} tear=${tear}`).toContain(v);
        expect(noLeftovers(dir), `k=${k}`).toEqual([]);
      },
    );
    expect(points).toBeGreaterThanOrEqual(2);
  });
  it("giá trị ghi hỏng nửa chừng không để lộ bí mật cũ trong .bak sau khi xóa khóa", () => {
    const dir = fresh(), file = join(dir, "la-secrets.json");
    const s = createLaSecretStore(box, file);
    s.set(KEY, "bi-mat-1"); s.set(KEY, "bi-mat-2"); s.delete(KEY);
    expect(createLaSecretStore(box, file).get(KEY)).toBeUndefined();
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), "utf8")).not.toMatch(/bi-mat-/);
    expect(noLeftovers(dir)).toEqual([]);
  });
  it("lỗi ghi thật (đĩa đầy): set ném write-failed, bộ nhớ khôi phục, file cũ còn nguyên", () => {
    const dir = fresh(), file = join(dir, "la-secrets.json");
    createLaSecretStore(box, file).set(KEY, "cu");
    const c = crashAt(1);
    const s = createLaSecretStore(box, file, c.ops);
    expect(() => s.set(KEY, "moi")).toThrow(/ghi/);
    expect(s.get(KEY)).toBe("cu");
    expect(createLaSecretStore(box, file).get(KEY)).toBe("cu");
  });
  it("file chính cụt (không còn bản nào): trống, không ném, không tạo .corrupt", () => {
    const dir = fresh(), file = join(dir, "la-secrets.json");
    writeFileSync(file, '{"v":1,"items":{"la.obs.password":{"k":"s","d":"enc:x');
    expect(createLaSecretStore(box, file).get(KEY)).toBeUndefined();
    expect(noLeftovers(dir)).toEqual([]);
  });
});

const dev = (id: string, ch = "a"): StoredPhoneDevice => ({ id, name: `Máy ${id}`, pairedAt: 1, lastSeenAt: 2, keyFingerprint: "", secretHash: ch.repeat(64) });
const ids = (l: StoredPhoneDevice[]) => l.map((d) => d.id).sort();

describe("phone/store: thiết bị ghép đôi", () => {
  it("mất điện tại mọi thao tác ghi: còn danh sách cũ HOẶC mới, không có .bak", () => {
    let dir = "";
    const points = forEachCrashPoint(
      () => { dir = fresh(); createFilePairingStore({ dir }).saveDevices([dev("a")]); },
      (fs) => { createFilePairingStore({ dir, fs }).saveDevices([dev("a"), dev("b", "b")]); },
      (k, tear) => {
        const got = ids(createFilePairingStore({ dir }).loadDevices());
        expect([["a"], ["a", "b"]], `k=${k} tear=${tear}`).toContainEqual(got);
        expect(noLeftovers(dir).filter((f) => f.endsWith(".bak")), `k=${k}`).toEqual([]);
      },
    );
    expect(points).toBeGreaterThanOrEqual(2);
  });
  it("thiết bị ĐÃ THU HỒI không sống lại khi file chính hỏng (cố ý không có .bak)", () => {
    const dir = fresh(), st = createFilePairingStore({ dir });
    st.saveDevices([dev("a"), dev("b", "b")]);
    st.saveDevices([dev("a")]); // thu hồi b
    writeFileSync(join(dir, "paired-devices.json"), '{"version":1,"devices":[{"id":"a"'); // hỏng/cụt
    expect(createFilePairingStore({ dir }).loadDevices()).toEqual([]);
    expect(existsSync(join(dir, "paired-devices.json.bak"))).toBe(false);
    expect(existsSync(join(dir, "paired-devices.json.corrupt"))).toBe(true); // bản hỏng giữ lại để điều tra như trước
  });
  it("nhật ký ghép đôi: dọn (prune) mất điện giữa chừng không làm mất cả nhật ký", () => {
    let dir = "";
    const entries = (d: string) => createFilePairingStore({ dir: d }).readLog(100).length;
    forEachCrashPoint(
      () => { dir = fresh(); const s = createFilePairingStore({ dir }); for (let i = 0; i < 6; i++) s.appendLog({ at: 1000 + i, kind: "connect" }); },
      (fs) => { createFilePairingStore({ dir, fs }).pruneLog(1003, 100); },
      (k, tear) => { expect([6, 3], `k=${k} tear=${tear}`).toContain(entries(dir)); },
    );
  });
});

describe("phone/tls: khóa riêng + chứng chỉ", () => {
  it("mất điện tại mọi thao tác ghi: còn khóa cũ HOẶC mới nguyên vẹn, không .bak", () => {
    let dir = "";
    const PEM_A = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n", PEM_B = PEM_A.replace("AAAA", "BBBBBBBBBBBB");
    const points = forEachCrashPoint(
      () => { dir = fresh(); fileSecretFiles(dir, { restrictAcl: false }).write("phone-tls-key.pem", PEM_A); },
      (fs) => { fileSecretFiles(dir, { restrictAcl: false, fs }).write("phone-tls-key.pem", PEM_B); },
      (k, tear) => {
        const got = fileSecretFiles(dir, { restrictAcl: false }).read("phone-tls-key.pem");
        expect([PEM_A, PEM_B], `k=${k} tear=${tear}`).toContain(got);
        expect(noLeftovers(dir), `k=${k}`).toEqual([]);
      },
    );
    expect(points).toBeGreaterThanOrEqual(2);
  });
});

/** StudyFs thật + điểm chết (kho học tập nhận fs tiêm vào, không qua SafeFsOps). */
function studyFsCrashing(k: number, tear: boolean): { fs: StudyFs; crashed(): boolean } {
  const base = nodeFs as unknown as StudyFs;
  let cnt = 0, dead = false;
  const gate = () => { if (dead) throw new PowerLoss(); cnt++; return cnt === k; };
  const die = (): never => { dead = true; throw new PowerLoss(); };
  return {
    crashed: () => dead,
    fs: {
      ...base,
      readFileSync: (p, e) => base.readFileSync(p, e), statSync: (p) => base.statSync(p), mkdirSync: (p, o) => base.mkdirSync(p, o), readdirSync: (p, o) => base.readdirSync(p, o),
      writeFileSync: (p, d) => { if (gate()) { if (tear) base.writeFileSync(p, d.slice(0, Math.floor(d.length / 2))); die(); } base.writeFileSync(p, d); },
      renameSync: (a, b) => { if (gate()) die(); base.renameSync(a, b); },
      unlinkSync: (p) => { if (gate()) die(); base.unlinkSync(p); },
    },
  };
}

describe("study/store: dữ liệu học tập", () => {
  const T = 1_800_000_000_000;
  const cardsOf = (dir: string) => openStudyStore(dir, nodeFs as unknown as StudyFs, () => T).data.cards.map((c) => c.id).sort();
  it("mất điện tại mọi thao tác ghi: còn bộ thẻ cũ HOẶC mới (không bao giờ rỗng)", () => {
    for (let k = 1; k <= 20; k++) {
      let survived = false;
      for (const tear of [false, true]) {
        const dir = fresh();
        const a = openStudyStore(dir, nodeFs as unknown as StudyFs, () => T);
        a.data.cards.push({ id: "c1", q: "q1", a: "a1", due: 0, interval: 0, ease: 2.5, reps: 0 });
        expect(a.save()).toBe(true);
        const c = studyFsCrashing(k, tear);
        const b = openStudyStore(dir, c.fs, () => T + 1);
        b.data.cards.push({ id: "c2", q: "q2", a: "a2", due: 0, interval: 0, ease: 2.5, reps: 0 });
        b.save();
        if (!c.crashed()) survived = true;
        const got = cardsOf(dir);
        expect([["c1"], ["c1", "c2"]], `k=${k} tear=${tear}`).toContainEqual(got);
      }
      if (survived) return;
    }
    throw new Error("không hết điểm chết");
  });
  it("file chính cụt sau hai lần lưu: khôi phục từ .bak, giữ bản hỏng thành study.json.corrupt-<ms>", () => {
    const dir = fresh();
    let t = T;
    const s = openStudyStore(dir, nodeFs as unknown as StudyFs, () => t);
    s.data.cards.push({ id: "c1", q: "q1", a: "a1", due: 0, interval: 0, ease: 2.5, reps: 0 });
    s.save();
    t += 600_000; // qua khoảng xoay .bak
    s.data.cards.push({ id: "c2", q: "q2", a: "a2", due: 0, interval: 0, ease: 2.5, reps: 0 });
    s.save();
    const full = readFileSync(join(dir, STUDY_FILE), "utf8");
    writeFileSync(join(dir, STUDY_FILE), full.slice(0, full.length / 2));
    const again = openStudyStore(dir, nodeFs as unknown as StudyFs, () => t + 1);
    expect(again.data.cards.map((c) => c.id)).toEqual(["c1"]);
    expect(again.corruptBackup).toMatch(/study\.json\.corrupt-\d+$/);
    expect(existsSync(again.corruptBackup!)).toBe(true);
  });
});
