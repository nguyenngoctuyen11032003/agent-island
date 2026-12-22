// Nợ Gói 11 → perf-debt (việc 5): các kho từng ghi không nguyên tử/không fsync nay đi qua safe-fs. Mất điện giả lập tại MỌI thao tác ghi.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { StoredPhoneDevice } from "../../src/core/pairing";
import { createFilePairingStore } from "../../src/main/phone/store";
import { fileSecretFiles } from "../../src/main/phone/tls";
import { resetRecoveries } from "../../src/main/safe-fs";
import { forEachCrashPoint } from "./crash-fs";

const root = mkdtempSync(join(tmpdir(), "ai-perfdebt-"));
let n = 0;
const fresh = () => { const d = join(root, `t${++n}`); mkdirSync(d, { recursive: true }); return d; };
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });
beforeEach(() => resetRecoveries());

const noLeftovers = (dir: string) => readdirSync(dir).filter((f) => /\.(bak|corrupt.*)$/.test(f));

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


