import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../../src/core/types";
import { ChatStore } from "../../src/main/chat-store";
import { readJsonSafe, recentRecoveries, resetRecoveries, writeJsonAtomic } from "../../src/main/safe-fs";
import { bindDataVault, dataCodec } from "../../src/main/secure/data-codec";
import { createSeal } from "../../src/main/secure/seal";
import { ENC_PREFIX, Vault } from "../../src/main/secure/vault";
import { SessionStore } from "../../src/main/store";
import { forEachCrashPoint } from "../perf-debt/crash-fs";
import { fakeSafeStorage } from "./helpers";

const root = mkdtempSync(join(tmpdir(), "ai-secstore-"));
let n = 0;
const fresh = () => { const d = join(root, `t${++n}`); mkdirSync(d, { recursive: true }); return d; };
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });

async function vaultFor(dir: string, user = "alice", available = true): Promise<Vault> {
  const v = new Vault({ seal: createSeal(fakeSafeStorage(user, { available })), keyFile: join(dir, "vault.key") });
  await v.init();
  return v;
}
beforeEach(() => { resetRecoveries(); });
afterEach(() => { bindDataVault(undefined); vi.useRealTimers(); });

const sess = (id: string, extra: Partial<Session> = {}): Session => ({ id, state: "ended", endedAt: Date.now(), lastEventAt: Date.now(), startedAt: Date.now() - 1000, projectName: "du-an-bi-mat", source: "cli", stats: {}, ...extra } as unknown as Session);
const SECRET = "du-an-bi-mat";
const startEv = (s: SessionStore, id: string) => s.apply({ sessionId: id, type: "session_start", ts: Date.now(), source: "cli", cwd: `C:\\${SECRET}` } as never);

describe("sessions.json: mã hóa nghỉ", () => {
  it("ghi ra dạng AIENC1:, không còn chữ thường; nạp lại đúng", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir));
    const s = new SessionStore(file);
    startEv(s, "real-1"); s.flush();
    const raw = readFileSync(file, "utf8");
    expect(raw.startsWith(ENC_PREFIX)).toBe(true);
    expect(raw).not.toContain("real-1");
    expect(raw).not.toContain(SECRET);
    const s2 = new SessionStore(file); s2.load();
    expect(s2.all().map((x) => x.id)).toEqual(["real-1"]);
  });
  it("DI CHUYỂN lần đầu: tệp chữ thường cũ → đọc đúng, ghi lại mã hóa NGAY, giữ .bak chữ thường; sau đó .bak cũng mã hóa", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    const old = [sess("legacy-1")];
    writeFileSync(file, JSON.stringify(old));
    bindDataVault(await vaultFor(dir));
    const s = new SessionStore(file); s.load();
    expect(s.all().map((x) => x.id)).toEqual(["legacy-1"]);
    expect(readFileSync(file, "utf8").startsWith(ENC_PREFIX)).toBe(true); // đã chuyển ngay khi nạp
    expect(JSON.parse(readFileSync(`${file}.bak`, "utf8"))[0].id).toBe("legacy-1"); // .bak chữ thường giữ một lần
    // "khởi động lại" (lần nạp kế tiếp): .bak chữ thường được thay bằng bản mã hóa NGAY khi nạp, không cần chờ lần ghi
    resetRecoveries();
    const s2 = new SessionStore(file); s2.load();
    expect(readFileSync(`${file}.bak`, "utf8").startsWith(ENC_PREFIX)).toBe(true);
    expect(readFileSync(`${file}.bak`, "utf8")).not.toContain("legacy-1");
    expect(new SessionStore(file).all()).toEqual([]);
    const s3 = new SessionStore(file); s3.load();
    expect(s3.all().map((x) => x.id)).toEqual(["legacy-1"]);
  });
  it("vault chưa gắn/DPAPI không khả dụng: ghi chữ thường như cũ, đọc chữ thường bình thường", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir, "alice", false));
    const s = new SessionStore(file); startEv(s, "real-2"); s.flush();
    expect(readFileSync(file, "utf8").startsWith("[")).toBe(true);
    const s2 = new SessionStore(file); s2.load();
    expect(s2.all().length).toBe(1);
  });
  it("GIẢI MÃ HỎNG (khác tài khoản Windows): không ghi đè, không xóa; giữ bản gốc .unreadable-<ts>; dùng .bak chữ thường nếu có; không thì trống", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir, "alice"));
    const a = new SessionStore(file); startEv(a, "real-alice"); a.flush();
    const bytes = readFileSync(file, "utf8");
    // đăng nhập tài khoản khác: dùng thư mục khóa khác (khóa của alice không mở được)
    const dir2 = fresh();
    writeFileSync(join(dir2, "vault.key"), readFileSync(join(dir, "vault.key")));
    bindDataVault(await vaultFor(dir2, "bob"));
    const b = new SessionStore(file); b.load();
    expect(b.all()).toEqual([]);
    const kept = readdirSync(dir).filter((f) => f.startsWith("sessions.json.unreadable-"));
    expect(kept.length).toBe(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(bytes);
    expect(recentRecoveries().some((e) => e.kind === "lost" && e.problem === "undecryptable" && e.label === "sessions")).toBe(true);
  });
  it("GIẢI MÃ HỎNG nhưng có .bak chữ thường: dùng .bak, vẫn giữ bản gốc .unreadable-<ts>, báo 'đã khôi phục'", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir, "alice"));
    const a = new SessionStore(file); startEv(a, "real-alice"); a.flush();
    const bytes = readFileSync(file, "utf8");
    writeFileSync(`${file}.bak`, JSON.stringify([sess("tu-bak")]));
    const dir2 = fresh(); writeFileSync(join(dir2, "vault.key"), readFileSync(join(dir, "vault.key")));
    bindDataVault(await vaultFor(dir2, "bob"));
    resetRecoveries();
    const c = new SessionStore(file); c.load();
    expect(c.all().map((x) => x.id)).toEqual(["tu-bak"]);
    expect(recentRecoveries().some((e) => e.kind === "restored" && e.from === "bak" && e.problem === "undecryptable")).toBe(true);
    const kept = readdirSync(dir).filter((f) => f.startsWith("sessions.json.unreadable-"));
    expect(kept.length).toBe(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(bytes);
    expect(readFileSync(file, "utf8").startsWith(ENC_PREFIX)).toBe(true); // đã ghi lại mã hóa bằng khóa hiện tại
  });
  it("hai lần ghi liên tiếp nhanh: thứ tự giữ nguyên, tệp cuối là bản mới nhất", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir));
    const s = new SessionStore(file);
    for (let i = 0; i < 30; i++) { startEv(s, `real-${i}`); s.flush(); }
    const r = readJsonSafe<Session[]>(file, { codec: dataCodec });
    expect(r.value?.length).toBe(30);
    expect(r.value?.at(-1)?.id).toBe("real-29");
  });
  it("lưu theo chu kỳ ≤ SAVE_MAX_WAIT_MS vẫn chạy với mã hóa (đồng hồ giả)", async () => {
    vi.useFakeTimers();
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir));
    const s = new SessionStore(file);
    for (let t = 0; t <= 6000 && !existsSync(file); t += 333) { startEv(s, "real-w"); vi.advanceTimersByTime(333); }
    expect(readFileSync(file, "utf8").startsWith(ENC_PREFIX)).toBe(true);
  });
});

describe("conversations.json (ChatStore): mã hóa nghỉ", () => {
  it("ghi mã hóa; nạp lại đúng; tệp chữ thường cũ di chuyển được", async () => {
    const dir = fresh(), file = join(dir, "conversations.json");
    const conv = [{ id: "c1", title: "Chuyện", createdAt: 1, updatedAt: 2, messages: [{ id: "m1", ts: 1, role: "user", content: "mật khẩu wifi là hunter2" }] }];
    writeFileSync(file, JSON.stringify(conv));
    bindDataVault(await vaultFor(dir));
    const c = new ChatStore(file);
    expect(c.get("c1")?.messages[0]?.content).toContain("hunter2");
    const raw = readFileSync(file, "utf8");
    expect(raw.startsWith(ENC_PREFIX)).toBe(true);
    expect(raw).not.toContain("hunter2");
    expect(JSON.parse(readFileSync(`${file}.bak`, "utf8"))[0].id).toBe("c1");
    const c2 = new ChatStore(file);
    expect(readFileSync(`${file}.bak`, "utf8").startsWith(ENC_PREFIX)).toBe(true); // lần nạp kế tiếp: .bak chữ thường → mã hóa
    expect(c2.get("c1")?.title).toBe("Chuyện");
    const m = c2.create(); c2.append(m.id, { role: "user", content: "tin mới" }); c2.flush();
    expect(new ChatStore(file).list().length).toBe(2);
  });
  it("deferLoad: ghi trước khi nạp KHÔNG đè tệp thật bằng danh sách trống", async () => {
    const dir = fresh(), file = join(dir, "conversations.json");
    bindDataVault(await vaultFor(dir));
    const a = new ChatStore(file); const m = a.create(); a.append(m.id, { role: "user", content: "giữ lấy" }); a.flush();
    const before = readFileSync(file, "utf8");
    const late = new ChatStore(file, 400, undefined, true);
    late.flush();
    expect(readFileSync(file, "utf8")).toBe(before);
    late.load();
    expect(late.list().length).toBe(1);
  });
  it("không giải mã được: giữ .unreadable, khởi động trống, không mất tệp", async () => {
    const dir = fresh(), file = join(dir, "conversations.json");
    bindDataVault(await vaultFor(dir, "alice"));
    const a = new ChatStore(file); a.create(); a.flush();
    const bytes = readFileSync(file, "utf8");
    const dir2 = fresh(); writeFileSync(join(dir2, "vault.key"), readFileSync(join(dir, "vault.key")));
    bindDataVault(await vaultFor(dir2, "bob"));
    const b = new ChatStore(file);
    expect(b.list()).toEqual([]);
    const kept = readdirSync(dir).filter((f) => f.startsWith("conversations.json.unreadable-"));
    expect(kept.length).toBe(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(bytes);
  });
});

describe("mất điện giả lập tại MỌI thao tác ghi (mã hóa)", () => {
  const rows = (tag: string): Session[] => [sess(`${tag}-1`), sess(`${tag}-2`)];
  const idsOf = (v: Session[] | undefined) => [...new Set((v ?? []).map((x) => x.id.split("-")[0]))].join(",");

  it("ghi đè tệp đã mã hóa: sau mất điện đọc lại ra đúng bản cũ HOẶC mới, không bao giờ rỗng/không giải mã được", async () => {
    let dir = "", file = "";
    const v = await vaultFor(fresh());
    bindDataVault(v);
    const points = forEachCrashPoint(
      () => { resetRecoveries(); dir = fresh(); file = join(dir, "sessions.json"); writeJsonAtomic(file, rows("cu"), { codec: dataCodec }); writeJsonAtomic(file, rows("cu"), { codec: dataCodec, backup: false }); },
      (fs) => { writeJsonAtomic(file, rows("moi"), { codec: dataCodec, fs, backup: { minIntervalMs: 0 } }); },
      (k, tear) => {
        const r = readJsonSafe<Session[]>(file, { codec: dataCodec });
        expect(["cu", "moi"], `k=${k} tear=${tear}`).toContain(idsOf(r.value));
        // nếu còn tệp chính thì nó là dạng mã hóa (không để lộ bản rõ ra đĩa)
        const main = existsSync(file) ? readFileSync(file, "utf8") : "";
        expect(main === "" || main.startsWith(ENC_PREFIX) || tear, `k=${k}`).toBe(true);
        for (const f of readdirSync(dir)) { const t = readFileSync(join(dir, f), "utf8"); expect(t.includes("du-an-bi-mat"), `${f} k=${k}`).toBe(false); }
      },
    );
    expect(points).toBeGreaterThanOrEqual(3);
  });
  it("DI CHUYỂN (chữ thường → mã hóa) mất điện tại mọi điểm: dữ liệu cũ luôn còn đọc được", async () => {
    let file = "";
    bindDataVault(await vaultFor(fresh()));
    const points = forEachCrashPoint(
      () => { resetRecoveries(); const dir = fresh(); file = join(dir, "sessions.json"); writeFileSync(file, JSON.stringify(rows("cu"))); },
      (fs) => { writeJsonAtomic(file, rows("cu"), { codec: dataCodec, fs, backup: { minIntervalMs: 0 } }); },
      (k, tear) => {
        const r = readJsonSafe<Session[]>(file, { codec: dataCodec });
        expect(idsOf(r.value), `k=${k} tear=${tear}`).toBe("cu");
      },
    );
    expect(points).toBeGreaterThanOrEqual(3);
  });
});

describe("encryptPlainBackup", () => {
  it("không đụng .bak đã mã hóa (kể cả bản khác khóa) và không đụng khi tệp chính không đọc được", async () => {
    const dir = fresh(), file = join(dir, "sessions.json");
    bindDataVault(await vaultFor(dir));
    writeJsonAtomic(file, [sess("a")], { codec: dataCodec });
    writeFileSync(`${file}.bak`, "AIENC1:khac-khoa");
    new SessionStore(file).load();
    expect(readFileSync(`${file}.bak`, "utf8")).toBe("AIENC1:khac-khoa");
    // tệp chính hỏng: .bak chữ thường phải còn nguyên (đang là bản cứu duy nhất)
    writeFileSync(file, "AIENC1:hong"); writeFileSync(`${file}.bak`, JSON.stringify([sess("tu-bak")]));
    const s = new SessionStore(file); s.load();
    expect(s.all().map((x) => x.id)).toEqual(["tu-bak"]);
  });
});
