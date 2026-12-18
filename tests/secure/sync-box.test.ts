// Hộp đồng bộ (la-secrets, clip.bin): ghi dạng mới AIENC1:, đọc được cả blob safeStorage CŨ (ghi bằng bản đồng bộ) sau khi prime.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createClipPersist, nodeClipFs } from "../../src/main/clip/persist";
import { createLaSecretStore } from "../../src/main/la/secrets";
import { createSeal } from "../../src/main/secure/seal";
import { createSyncBox } from "../../src/main/secure/sync-box";
import { ENC_PREFIX, Vault } from "../../src/main/secure/vault";
import { createSerialQueue } from "../../src/main/secure/queue";
import { createTokenStore, type AccountRecord } from "../../src/main/calendar/tokens";
import { fakeSafeStorage } from "./helpers";

const root = mkdtempSync(join(tmpdir(), "ai-syncbox-"));
let n = 0;
const fresh = () => join(root, `s${++n}`);
afterAll(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows */ } });

async function mk(dir: string, user = "alice") {
  const ss = fakeSafeStorage(user);
  const seal = createSeal(ss);
  const vault = new Vault({ seal, keyFile: join(dir, "vault.key") });
  await vault.init();
  return { ss, seal, vault, box: createSyncBox({ seal, vault: () => vault }) };
}

describe("SyncBox", () => {
  it("mã hóa/giải mã đồng bộ dạng mới; không gọi safeStorage đồng bộ", async () => {
    const dir = fresh();
    const { box, ss } = await mk(dir);
    const e = box.encrypt("bí mật");
    expect(e.startsWith(ENC_PREFIX)).toBe(true);
    expect(box.decrypt(e)).toBe("bí mật");
    expect(box.decrypt(Buffer.from(e, "utf8"))).toBe("bí mật");
    expect(ss.calls.sync).toBe(0);
  });
  it("blob CŨ (safeStorage đồng bộ) mở được sau prime; chưa prime / khác tài khoản → ném", async () => {
    const dir = fresh();
    const { box, ss } = await mk(dir);
    const legacy = ss.encryptString("token-cũ");
    expect(() => box.decrypt(legacy)).toThrow();
    expect(await box.prime([legacy.toString("base64")])).toBe(1);
    expect(box.decrypt(legacy)).toBe("token-cũ");
    const other = fakeSafeStorage("bob").encryptString("của bob");
    expect(await box.prime([other.toString("base64")])).toBe(0);
    expect(() => box.decrypt(other)).toThrow();
  });
  it("vault không hoạt động (DPAPI tắt): available() false, encrypt ném", async () => {
    const dir = fresh();
    const seal = createSeal(fakeSafeStorage("a", { available: false }));
    const vault = new Vault({ seal, keyFile: join(dir, "vault.key") });
    await vault.init();
    const box = createSyncBox({ seal, vault: () => vault });
    expect(box.available()).toBe(false);
    expect(() => box.encrypt("x")).toThrow();
  });
  it("kho bí mật Live Activity: đọc được bí mật đã lưu bằng bản cũ, ghi mới bằng dạng mới, tệp không có chữ rõ", async () => {
    const dir = fresh();
    const { box, ss } = await mk(dir);
    const file = join(dir, "la-secrets.json");
    const legacyB64 = ss.encryptString("mat-khau-obs").toString("base64");
    writeFileSync(file, JSON.stringify({ v: 1, items: { "la.obs.password": { k: "b", d: legacyB64 } } }));
    await box.prime([legacyB64]);
    const store = createLaSecretStore({ available: () => box.available(), encrypt: (s) => box.encrypt(s), decrypt: (b) => box.decrypt(b) }, file);
    expect(store.get("la.obs.password")).toBe("mat-khau-obs");
    store.set("la.ha.token", "token-ha-moi");
    expect(store.get("la.ha.token")).toBe("token-ha-moi");
    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain("token-ha-moi");
    expect(raw).toContain(ENC_PREFIX);
    expect(raw).toContain(legacyB64); // mục cũ không bị đụng tới
    const again = createLaSecretStore({ available: () => box.available(), encrypt: (s) => box.encrypt(s), decrypt: (b) => box.decrypt(b) }, file);
    expect(again.get("la.ha.token")).toBe("token-ha-moi");
    expect(again.get("la.obs.password")).toBe("mat-khau-obs");
  });
  it("clip.bin: đọc bản cũ (DPAPI) sau prime, ghi lại dạng mới", async () => {
    const dir = fresh();
    const { box, ss } = await mk(dir);
    const file = join(dir, "clip.bin");
    const items = [{ id: 1, text: "dòng clipboard", ts: 1, pinned: false }];
    const legacy = ss.encryptString(JSON.stringify({ v: 1, items }));
    writeFileSync(file, legacy);
    await box.prime([legacy.toString("base64")]);
    const p = createClipPersist({ file, box: { available: () => box.available(), encrypt: (s) => Buffer.from(box.encrypt(s), "utf8"), decrypt: (b) => box.decrypt(b) }, fs: nodeClipFs });
    expect(p.load()).toEqual(items);
    expect(p.save([{ id: 2, text: "mới", ts: 2, pinned: true }])).toBe(true);
    expect(readFileSync(file).subarray(0, ENC_PREFIX.length).toString("utf8")).toBe(ENC_PREFIX);
    expect(readFileSync(file, "utf8")).not.toContain("mới");
    expect(p.load().map((i) => i.text)).toEqual(["mới"]);
  });
});

describe("hàng đợi tuần tự + kho token với hộp Async chậm thất thường", () => {
  it("serialQueue giữ thứ tự dù việc đầu chậm hơn; lỗi không chặn việc sau", async () => {
    const q = createSerialQueue();
    const out: number[] = [];
    const p = [
      q.run(async () => { await new Promise((r) => setTimeout(r, 30)); out.push(1); }),
      q.run(async () => { throw new Error("x"); }).catch(() => out.push(-1)),
      q.run(async () => { out.push(3); }),
    ];
    await Promise.all(p); await q.idle();
    expect(out).toEqual([1, -1, 3]);
  });
  it("kho token: nhiều put liên tiếp với mã hóa Async có độ trễ ngẫu nhiên → bản cuối thắng, không bao giờ đảo thứ tự", async () => {
    const dir = fresh(); const file = join(dir, "tokens.json");
    const ss = fakeSafeStorage();
    const seal = createSeal(ss);
    await seal.available();
    let k = 0;
    const box = {
      available: () => seal.availableNow(),
      encrypt: async (s: string) => { await new Promise((r) => setTimeout(r, k++ % 2 === 0 ? 25 : 1)); return seal.seal(s); },
      decrypt: (s: string) => seal.open(s),
    };
    const rec = (label: string): AccountRecord => ({ id: "a1", provider: "google", label, createdAt: 1, secret: { kind: "oauth", accessToken: "A", expiresAt: 1, scope: "x" }, calendars: [] });
    const s = createTokenStore({ file, box });
    await s.ready();
    for (let i = 1; i <= 6; i++) s.put(rec(`v${i}`));
    expect(await s.flushed()).toBe(true);
    const s2 = createTokenStore({ file, box }); await s2.ready();
    expect(s2.get("a1")?.label).toBe("v6");
    // remove giữa lúc đang chờ ghi: không "sống lại"
    s2.put(rec("v7")); s2.remove("a1"); await s2.flushed();
    const s3 = createTokenStore({ file, box }); await s3.ready();
    expect(s3.ids()).toEqual([]);
  });
});
