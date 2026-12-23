import { describe, expect, it, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync, unlinkSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InboxStore, UNDECRYPTABLE_TITLE, type InboxStoreOptions } from "../../src/main/inbox/store";
import { MIGRATIONS, type Migration } from "../../src/main/inbox/migrations";
import { createKeyFile } from "../../src/main/inbox/crypto";
import { createInboxService } from "../../src/main/inbox/service";
import { brokenWrapper, fakeClock, fakeWrapper, input, unavailableWrapper } from "./store-helpers";

const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const DAY = 86_400_000;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dirs: string[] = [];
const stores: InboxStore[] = [];
function tmp(): string { const d = mkdtempSync(join(tmpdir(), "inbox-dur-")); dirs.push(d); return d; }
afterEach(() => {
  for (const s of stores.splice(0)) { try { s.close(); } catch { /* đã đóng */ } }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function disk(dir: string, o: Partial<InboxStoreOptions> = {}, clock = fakeClock(T0 + 3_600_000)): Promise<InboxStore> {
  const s = await InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: clock.now, dayOf: utcDay, busyTimeoutMs: 200, ...o });
  stores.push(s);
  return s;
}
function ok(s: InboxStore) { expect(s.verifyInvariants()).toEqual([]); }

/** Mọi file trong thư mục hộp thư (đệ quy 1 cấp: backups/). */
function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) for (const g of readdirSync(p)) out.push(join(p, g)); else out.push(p);
  }
  return out;
}
/** Tìm chuỗi dấu trong toàn bộ byte (UTF-8 và UTF-16LE). Trả danh sách "file: dấu". */
function scan(dir: string, markers: string[]): string[] {
  const hits: string[] = [];
  for (const f of allFiles(dir)) {
    const buf = readFileSync(f);
    for (const m of markers) {
      if (buf.includes(Buffer.from(m, "utf8")) || buf.includes(Buffer.from(m, "utf16le"))) hits.push(`${f}: ${m}`);
    }
  }
  return hits;
}

const MARK = {
  title: "SECRET-MARKER-TITLE-7f3a",
  body: "BODY-MARKER-only-in-matchText-91c",
  preview: "PREVIEW-MARKER-22b",
  sk: "sk-live-MARKER9988abcdEFGH",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJtYXJrZXIifQ.c2lnbWFya2Vy",
  sender: "Trần Bí Mật Marker",
  senderFold: "tran bi mat marker",
  handle: "marker.person@example.com",
  conv: "Nhóm MARKER-CONV",
  convKey: "zalo|MARKER-CONVKEY",
  link: "https://x.example/MARKER-LINK",
  otp: "908172",
  otpText: "Ma xac thuc OTP-MARKER-BANK",
};
const markers = Object.values(MARK);

function seedMarkers(s: InboxStore, at: number) {
  s.ingest(input({
    receivedAt: at, title: `${MARK.title} ${MARK.sk}`, preview: `${MARK.preview} ${MARK.jwt}`, matchText: `${MARK.title} ${MARK.body}`,
    sender: { name: MARK.sender, handle: MARK.handle }, conversation: { key: MARK.convKey, kind: "group", keyQuality: "derived", title: MARK.conv },
    deepLink: { kind: "uri", uri: MARK.link },
  }));
  s.ingest(input({
    receivedAt: at, sensitivity: "otp", title: MARK.otpText, preview: `${MARK.otpText} ${MARK.otp}`, matchText: `${MARK.otpText} ${MARK.otp}`,
    otpCode: MARK.otp, sender: { name: MARK.sender },
  }));
}

describe("InboxStore trên đĩa: chế độ mở, khóa, mồ côi (P14, P18 cùng tiến trình)", () => {
  it("mở disk: tạo inbox.db + inbox.key; ack durable=true; đóng/mở lại còn dữ liệu", async () => {
    const d = tmp();
    const s = await disk(d);
    expect(s.mode).toBe("disk");
    expect(existsSync(join(d, "inbox.db"))).toBe(true);
    expect(existsSync(join(d, "inbox.key"))).toBe(true);
    const r = s.ingest(input());
    expect(r.durable).toBe(true);
    s.close();
    const s2 = await disk(d);
    expect(s2.get(r.itemId!)?.id).toBe(r.itemId);
    ok(s2);
  });

  it("KeyWrapper không khả dụng ⇒ chế độ RAM (không bao giờ ghi bản rõ), không tạo file", async () => {
    const d = tmp();
    const s = await disk(d, { keyWrapper: unavailableWrapper() });
    expect(s.mode).toBe("memory");
    expect(s.memoryReason).toBe("key-unavailable");
    s.ingest(input());
    expect(readdirSync(d)).toEqual([]);
  });

  it("mất inbox.key ⇒ DB cũ đổi tên .orphan-*, tạo khóa + DB mới, không rơi về bản rõ", async () => {
    const d = tmp();
    const s = await disk(d);
    seedMarkers(s, T0);
    s.close();
    unlinkSync(join(d, "inbox.key"));
    const s2 = await disk(d);
    expect(s2.mode).toBe("disk");
    expect(s2.orphanedTo).toMatch(/inbox\.db\.orphan-\d+$/);
    expect(existsSync(s2.orphanedTo!)).toBe(true);
    expect(s2.query({ filter: "all", limit: 10, includeHandled: true }).total).toBe(0);
    expect(scan(d, markers)).toEqual([]);
    ok(s2);
  });

  it("unwrap lỗi (đổi người dùng Windows / mất DPAPI) ⇒ mồ côi cả DB và khóa cũ, DB mới dùng được", async () => {
    const d = tmp();
    const s = await disk(d);
    s.ingest(input());
    s.close();
    const s2 = await disk(d, { keyWrapper: brokenWrapper() });
    expect(s2.mode).toBe("disk");
    expect(s2.orphanedTo).toBeDefined();
    expect(readdirSync(d).some((f) => f.startsWith("inbox.key.orphan-"))).toBe(true);
    expect(s2.query({ filter: "all", limit: 10 }).total).toBe(0);
  });

  it("inbox.key bị thay bằng khóa khác (DEK hợp lệ nhưng không khớp DB) ⇒ mồ côi DB, giữ khóa", async () => {
    const d = tmp();
    const s = await disk(d);
    s.ingest(input());
    s.close();
    await createKeyFile(join(d, "inbox.key"), fakeWrapper());
    const s2 = await disk(d);
    expect(s2.orphanedTo).toBeDefined();
    expect(s2.query({ filter: "all", limit: 10 }).total).toBe(0);
    s2.ingest(input());
    s2.close();
    const s3 = await disk(d);
    expect(s3.orphanedTo).toBeUndefined();
    expect(s3.query({ filter: "all", limit: 10 }).total).toBe(1);
  });

  it("P14: sửa 1 byte payload ⇒ item 'không giải mã được', cột bản rõ vẫn dùng, không crash; tráo blob giữa hai hàng ⇒ cả hai lỗi", async () => {
    const d = tmp();
    const s = await disk(d);
    const a = s.ingest(input({ priority: 3 })).itemId!;
    const b = s.ingest(input({ priority: 1 })).itemId!;
    const c = s.ingest(input({ priority: 2 })).itemId!;
    const blob = (id: string) => s.db().get<{ p: Uint8Array }>("SELECT payload_enc p FROM items WHERE id = ?", id)!.p;
    const t = Uint8Array.from(blob(a)); t[20] ^= 0xff;
    s.db().run("UPDATE items SET payload_enc = ? WHERE id = ?", t, a);
    const ia = s.get(a)!;
    expect(ia).toMatchObject({ title: UNDECRYPTABLE_TITLE, preview: "", decryptError: true, priority: 3, state: "new" });
    const pb = blob(b), pc = blob(c);
    s.db().run("UPDATE items SET payload_enc = ? WHERE id = ?", pc, b);
    s.db().run("UPDATE items SET payload_enc = ? WHERE id = ?", pb, c);
    expect(s.get(b)!.decryptError).toBe(true);
    expect(s.get(c)!.decryptError).toBe(true);
    const list = s.query({ filter: "all", limit: 10 });
    expect(list.items.map((x) => x.id)).toEqual([a, c, b]);
    expect(s.query({ filter: "all", text: "tiêu đề", limit: 10 }).items).toEqual([]);
    ok(s);
  });

  it("P18 (cùng tiến trình): kho thứ hai mở cùng thư mục ⇒ RAM 'locked', không đụng dữ liệu kho đầu", async () => {
    const d = tmp();
    const s1 = await disk(d);
    const id = s1.ingest(input()).itemId!;
    const s2 = await disk(d);
    expect(s2.mode).toBe("memory");
    expect(s2.memoryReason).toBe("locked");
    s2.ingest(input());
    expect(s1.get(id)).toBeDefined();
    expect(s1.query({ filter: "all", limit: 10 }).total).toBe(1);
    ok(s1);
  });
});

describe("P13 không bản rõ: quét toàn bộ byte db/-wal/-shm/backups/key", () => {
  it("tự kiểm bộ quét: tìm thấy dấu UTF-8 và UTF-16LE khi có", () => {
    const d = tmp();
    require("node:fs").writeFileSync(join(d, "a.bin"), Buffer.concat([Buffer.from("xx"), Buffer.from(MARK.sender, "utf16le")]));
    require("node:fs").writeFileSync(join(d, "b.bin"), Buffer.from(`..${MARK.jwt}..`));
    expect(scan(d, markers).length).toBe(2);
  });

  it("chuỗi dấu (tiêu đề, nội dung, sk-…, JWT, tên, handle, cuộc trò chuyện, link, OTP) không xuất hiện trong bất kỳ file nào", async () => {
    const d = tmp();
    const s = await disk(d, { migrations: [MIGRATIONS[0]!] });
    seedMarkers(s, T0 + 3_599_000);
    // giải mã vẫn ra đúng (dữ liệu có thật, chỉ là đã mã hóa)
    expect(JSON.stringify(s.exportAll())).toContain(MARK.title);
    expect(s.otpCode(s.exportAll().find((x) => x.sensitivity === "otp")!.id)).toBe(MARK.otp);
    expect(scan(d, markers)).toEqual([]); // khi đang mở: dữ liệu nằm trong -wal
    s.close();
    expect(scan(d, markers)).toEqual([]);
    // nâng migration tạo bản sao lưu: cũng không có bản rõ
    const V2: Migration = { version: 2, name: "x", sql: "CREATE TABLE extra_t (a INTEGER) STRICT" };
    const s2 = await disk(d, { migrations: [MIGRATIONS[0]!, V2] });
    expect(readdirSync(join(d, "backups")).length).toBe(1);
    expect(s2.query({ filter: "all", limit: 10 }).items.find((x) => x.title.includes(MARK.title))).toBeDefined();
    s2.close();
    expect(scan(d, markers)).toEqual([]);
  });

  it("xuất dữ liệu (bản rõ có chủ đích) không chứa chữ/mã của tin nhạy cảm", async () => {
    const d = tmp();
    const s = await disk(d);
    seedMarkers(s, T0 + 3_599_000);
    const out = JSON.stringify(s.exportAll());
    expect(out).toContain(MARK.title);
    expect(out).not.toContain(MARK.otp);
    expect(out).not.toContain(MARK.otpText);
  });
});

describe("P15 hạn lưu, trần số item", () => {
  it("purge chỉ xóa expires_at ≤ now, không xóa 'pending'; expired/expired_unseen khớp; integrity sạch sau incremental_vacuum", async () => {
    const d = tmp();
    const clock = fakeClock(T0);
    const s = await disk(d, {}, clock);
    const ctx = { at: T0, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
    const decide = (id: string) => s.recordDecision(id, { at: T0, verdict: "inbox-only", priority: s.get(id)!.priority, score: 0, reasons: [{ code: "default-inbox-only" }], ctx });
    const oldNew = s.ingest(input({ receivedAt: T0 - 8 * DAY, priority: 3 })).itemId!;  // tin 7 ngày: hết hạn, chưa xem, mức 3
    const oldRead = s.ingest(input({ receivedAt: T0 - 8 * DAY, priority: 1 })).itemId!;
    const oldPending = s.ingest(input({ receivedAt: T0 - 8 * DAY })).itemId!;            // không quyết ⇒ không xóa
    const invite = s.ingest(input({ receivedAt: T0 - 8 * DAY, kind: "invite" })).itemId!; // lịch 30 ngày: còn
    const fresh = s.ingest(input({ receivedAt: T0 - DAY })).itemId!;
    for (const id of [oldNew, oldRead, invite, fresh]) decide(id);
    s.setState(oldRead, "read");
    const r = s.purge();
    expect(r).toMatchObject({ expired: 2, expiredUnseen: 1, evicted: 0, overCap: false });
    expect(s.get(oldNew)).toBeUndefined();
    expect(s.get(oldRead)).toBeUndefined();
    expect(s.get(oldPending)).toBeDefined();
    expect(s.get(invite)).toBeDefined();
    expect(s.get(fresh)).toBeDefined();
    expect(s.counters("windows-toast", utcDay(T0))).toMatchObject({ expired: 2, expiredUnseen: 1 });
    expect(s.integrityCheck()).toBe("ok");
    ok(s);
  });

  it("tin nhạy cảm: nội dung xóa sau 10 phút (payload NULL), hàng còn tới 24 h; mã OTP RAM hết hạn", async () => {
    const d = tmp();
    const clock = fakeClock(T0);
    const s = await disk(d, {}, clock);
    const id = s.ingest(input({ receivedAt: T0, sensitivity: "bank", otpCode: "111222" })).itemId!;
    expect(s.otpCode(id)).toBe("111222");
    clock.advance(10 * 60_000);
    expect(s.otpCode(id)).toBeUndefined();
    expect(s.purge().sensitiveCleared).toBe(1);
    expect(s.db().get<{ p: Uint8Array | null }>("SELECT payload_enc p FROM items WHERE id = ?", id)!.p).toBeNull();
    expect(s.get(id)).toMatchObject({ title: "", sensitivity: "bank" });
    s.recordDecision(id, { at: clock.now(), verdict: "inbox-only", priority: 1, score: 0, reasons: [{ code: "sensitive-redacted" }], ctx: { at: 0, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 } });
    clock.set(T0 + 24 * 3_600_000);
    expect(s.purge().expired).toBe(1);
    ok(s);
  });

  it("vượt maxItems: xóa handled → read → seen → new<3; không bao giờ xóa new mức ≥ 3 ⇒ overCap", async () => {
    const d = tmp();
    const s = await disk(d, { maxItems: 3 });
    const ctx = { at: 0, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
    const mk = (p: 0 | 1 | 2 | 3 | 4, st?: "handled" | "read" | "seen") => {
      const id = s.ingest(input({ priority: p })).itemId!;
      s.recordDecision(id, { at: 0, verdict: "inbox-only", priority: p, score: 0, reasons: [{ code: "default-inbox-only" }], ctx });
      if (st) s.setState(id, st);
      return id;
    };
    const urgent = [mk(4), mk(3), mk(4), mk(3)];
    const handled = mk(1, "handled"); const read = mk(1, "read"); const low = mk(1);
    const r = s.purge();
    expect(r.evicted).toBe(3);
    expect(r.overCap).toBe(true);
    for (const id of urgent) expect(s.get(id)).toBeDefined();
    for (const id of [handled, read, low]) expect(s.get(id)).toBeUndefined();
    ok(s);
  });
});

describe("P16 hoãn/im lặng/nhắc bền qua khởi động lại; P17 qua InboxStore", () => {
  it("hoãn qua tắt/mở app ⇒ xuất hiện lại đúng một lần ở ≥ snoozed_until; mute còn hiệu lực; con trỏ còn", async () => {
    const d = tmp();
    const clock = fakeClock(T0);
    const s = await disk(d, {}, clock);
    const id = s.ingest(input({ conversation: { key: "c1", kind: "dm", keyQuality: "exact", title: "Lan" } })).itemId!;
    const conv = s.get(id)!.conversationId!;
    s.snooze(id, T0 + 3_600_000);
    s.muteConversation(conv, T0 + 7_200_000);
    s.setMute("logical_source", "zalo", "mute", null);
    s.setRemind(id, { count: 2, nextAt: T0 + 1_800_000 });
    s.setSilenced(id, true);
    s.ingestBatch("gmail:acc1", [], { cursor: "hist-77" });
    s.close();
    clock.set(T0 + 1_800_000);
    const s2 = await disk(d, {}, clock);
    expect(s2.takeDueSnoozes()).toEqual([]);
    expect(s2.dueReminders().map((x) => x.id)).toEqual([id]);
    clock.set(T0 + 3_600_000);
    expect(s2.takeDueSnoozes().map((x) => x.id)).toEqual([id]);
    s2.close();
    const s3 = await disk(d, {}, clock);
    expect(s3.takeDueSnoozes()).toEqual([]);
    expect(s3.conversation(conv)).toMatchObject({ mutedUntil: T0 + 7_200_000, mutedForever: false, title: "Lan" });
    expect(s3.activeMutes()).toEqual([{ scope: "logical_source", target: "zalo", mode: "mute" }]);
    expect(s3.get(id)).toMatchObject({ silenced: true, remind: { count: 2, nextAt: T0 + 1_800_000 } });
    expect(s3.cursor("gmail:acc1")).toBe("hist-77");
    ok(s3);
  });

  it("P5 trên đĩa: lỗi trước COMMIT rồi mở lại ⇒ con trỏ và item cùng không có", async () => {
    const d = tmp();
    const s = await disk(d);
    s.debugSetBeforeCommit(() => { throw new Error("sập"); });
    expect(() => s.ingestBatch("gmail:acc1", [input({ sourceId: "gmail:acc1", channel: "api" })], { cursor: "c-1" })).toThrow();
    s.close();
    const s2 = await disk(d);
    expect(s2.cursor("gmail:acc1")).toBeUndefined();
    expect(s2.totals().received).toBe(0);
    expect(s2.query({ filter: "all", limit: 10 }).total).toBe(0);
  });

  it("P17: migration lỗi ⇒ RAM 'migration-failed', file giữ nguyên; user_version mới hơn ⇒ RAM 'downgrade'", async () => {
    const d = tmp();
    const s = await disk(d, { migrations: [MIGRATIONS[0]!] });
    const id = s.ingest(input()).itemId!;
    s.close();
    const bad: Migration = { version: 2, name: "bad", sql: "ALTER TABLE items ADD COLUMN x TEXT; NOT SQL" };
    const sBad = await disk(d, { migrations: [MIGRATIONS[0]!, bad] });
    expect(sBad.mode).toBe("memory");
    expect(sBad.memoryReason).toBe("migration-failed");
    sBad.close();
    const sOk = await disk(d, { migrations: [MIGRATIONS[0]!] });
    expect(sOk.get(id)).toBeDefined();
    sOk.db().exec("PRAGMA user_version = 99");
    sOk.close();
    const sNew = await disk(d);
    expect(sNew.mode).toBe("memory");
    expect(sNew.memoryReason).toBe("downgrade");
  });
});

describe("xóa toàn bộ (wipe) và chế độ RAM", () => {
  it("wipe trên đĩa: xóa DB/WAL/sao lưu/mồ côi, crypto-shred khóa (khóa mới), kho dùng tiếp được", async () => {
    const d = tmp();
    const s0 = await disk(d, { migrations: [MIGRATIONS[0]!] });
    seedMarkers(s0, T0);
    s0.close();
    const s = await disk(d, { migrations: [MIGRATIONS[0]!, { version: 2, name: "x", sql: "CREATE TABLE z (a INTEGER) STRICT" }] });
    expect(existsSync(join(d, "backups"))).toBe(true);
    const keyBefore = readFileSync(join(d, "inbox.key"), "utf8");
    await s.wipe();
    expect(s.mode).toBe("disk");
    expect(existsSync(join(d, "backups"))).toBe(false);
    expect(readFileSync(join(d, "inbox.key"), "utf8")).not.toBe(keyBefore);
    expect(s.query({ filter: "all", limit: 10, includeHandled: true }).total).toBe(0);
    expect(s.totals().received).toBe(0);
    s.ingest(input());
    expect(s.query({ filter: "all", limit: 10 }).total).toBe(1);
    expect(scan(d, markers)).toEqual([]);
    ok(s);
  });

  it("wipe ở chế độ RAM làm trống kho", async () => {
    const s = await InboxStore.open({ persist: false });
    stores.push(s);
    s.ingest(input());
    await s.wipe();
    expect(s.mode).toBe("memory");
    expect(s.query({ filter: "all", limit: 10 }).total).toBe(0);
  });
});

describe("khóa bị giữ tạm thời, DB hỏng", () => {
  it("inbox.key đang bị ứng dụng khác giữ ⇒ chạy tạm ở RAM, KHÔNG bỏ hộp thư cũ; lần mở sau đọc lại đủ", async () => {
    const d = tmp(); const s = await disk(d); s.ingest(input()); s.close();
    {
      const s2 = await disk(d, { readKey: () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }); } }); expect(s2.mode).toBe("memory"); expect(s2.memoryReason).toBe("locked"); s2.close();
      expect(readdirSync(d).filter((f) => f.includes("orphan"))).toEqual([]);
    }
    const s3 = await disk(d); expect(s3.orphanedTo).toBeUndefined(); expect(s3.query({ filter: "all", limit: 10 }).total).toBe(1);
  });
  it("mở khóa Windows lỗi thoáng qua (dịch vụ mã hóa chưa sẵn sàng) ⇒ thử lại, không bỏ hộp thư cũ", async () => {
    const d = tmp(); const s = await disk(d); s.ingest(input()); s.close();
    const w = fakeWrapper(); let n = 0;
    const s2 = await disk(d, { keyWrapper: { ...w, unwrap: (b) => { if (n++ === 0) throw new Error("tạm thời"); return w.unwrap(b); } } });
    expect(s2.orphanedTo).toBeUndefined(); expect(s2.query({ filter: "all", limit: 10 }).total).toBe(1);
  });
  it("inbox.db bị ghi đè bằng rác ⇒ giữ lại bản hỏng cạnh đó, dựng hộp thư mới trên đĩa (không kẹt ở RAM mãi)", async () => {
    const d = tmp(); const s = await disk(d); s.ingest(input()); s.close();
    writeFileSync(join(d, "inbox.db"), "không phải sqlite ".repeat(2000)); for (const f of ["inbox.db-wal", "inbox.db-shm"]) rmSync(join(d, f), { force: true });
    const s2 = await disk(d); expect(s2.mode).toBe("disk"); expect(s2.orphanedTo).toBeDefined(); s2.ingest(input()); s2.close();
    const s3 = await disk(d); expect(s3.query({ filter: "all", limit: 10 }).total).toBe(1); expect(s3.orphanedTo).toBeUndefined();
  });
  it("trang giữa DB hỏng (đầu tệp còn đúng) ⇒ dịch vụ phát hiện lúc khởi động và dựng lại, tin mới vẫn lưu được", async () => {
    const d = tmp(); const s = await disk(d); for (let i = 0; i < 400; i++) s.ingest(input()); s.close();
    const f = join(d, "inbox.db"), buf = readFileSync(f); buf.fill(0x5a, 4096 * 3, buf.length - 4096); writeFileSync(f, buf);
    const s2 = await disk(d); const svc = service(s2);
    await svc.start(); expect(s2.orphanedTo).toBeDefined(); expect(s2.mode).toBe("disk"); expect(s2.ingest(input()).outcome).toBe("stored"); await svc.stop();
  });
  it("DB hỏng TRONG LÚC chạy ⇒ tự dựng lại, tin sau đó lưu được, không phải đợi mở lại app", async () => {
    const d = tmp(); const s = await disk(d); let push!: (id: string) => Promise<{ outcome: string }>; let rebuilt = 0;
    const src = { id: "windows-toast", channel: "windows-toast", reliability: "best-effort", backoff: { baseMs: 1, maxMs: 1, factor: 1 }, health: () => ({ connectionMode: "push" }), stop: async () => {}, catchUp: async () => ({}),
      start: async (c: { emit(r: unknown): Promise<{ outcome: string }> }) => { push = (id) => c.emit({ sourceId: "windows-toast", channel: "windows-toast", externalId: id, kind: "message", title: "An", body: `tin ${id}`, receivedAt: T0 }); } };
    const svc = service(s, { sources: [src] as never, onRebuilt: () => { rebuilt++; } }); await svc.start();
    expect((await push("1")).outcome).toBe("stored");
    const bad = vi.spyOn(s, "ingest").mockImplementationOnce(() => { throw Object.assign(new Error("database disk image is malformed"), { errcode: 11 }); });
    const chk = vi.spyOn(s, "integrityCheck").mockReturnValueOnce("hỏng");
    expect((await push("2")).outcome).toBe("rejected");
    await vi.waitFor(() => { expect(rebuilt).toBe(1); }); bad.mockRestore(); chk.mockRestore();
    expect((await push("3")).outcome).toBe("stored"); expect(s.mode).toBe("disk"); await svc.stop();
  });
  it("kiểm toàn vẹn (tốn vài trăm ms khi hộp thư đầy) chỉ chạy lại sau 7 ngày, không chạy mỗi lần mở app", async () => {
    const d = tmp(); const c = fakeClock(T0); let n = 0;
    const boot = async () => { const s = await disk(d, {}, c); const v = s.verifyInvariants.bind(s); s.verifyInvariants = () => { n++; return v(); }; const svc = service(s); await svc.start(); await svc.stop(); s.close(); };
    await boot(); await boot(); c.advance(6 * DAY); await boot(); expect(n).toBe(1); c.advance(2 * DAY); await boot(); expect(n).toBe(2); c.advance(-30 * DAY); await boot(); expect(n).toBe(3);
  });
});
function service(store: InboxStore, over: Partial<Parameters<typeof createInboxService>[0]> = {}) {
  return createInboxService({ store, sources: [], settings: () => ({ vipNames: [], keywords: [], sensitiveKeywords: [], remindMinutes: [] }) as never, saveSettings: () => ({}) as never, log: () => {},
    context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false }), onChanged: () => {}, remind: () => {}, openLink: () => false, openFix: () => {}, ...over });
}
