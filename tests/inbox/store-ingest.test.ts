import { describe, expect, it, afterEach } from "vitest";
import { InboxStore, type IngestInput } from "../../src/main/inbox/store";
import { apiCopy, fakeClock, genEvents, input, mulberry32, shuffle } from "./store-helpers";

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) { try { s.close(); } catch { /* */ } } });

async function mem(clock = fakeClock(T0 + 2 * 3_600_000)): Promise<InboxStore> {
  const s = await InboxStore.open({ persist: false, now: clock.now, dayOf: utcDay });
  stores.push(s);
  return s;
}

function ok(s: InboxStore) { expect(s.verifyInvariants()).toEqual([]); }

/** Chữ ký trạng thái độc lập khóa (dùng cho P2/P3/P4): mỗi item = lớp id + nội dung hợp nhất. */
function signature(s: InboxStore): string[] {
  return s.exportAll({ includeAliases: true }).map((r) => JSON.stringify([
    [r.id, ...r.aliases].sort(), r.title, r.preview, r.channels, r.routes, r.receivedAt, r.priority, r.state,
    // conversationId phụ thuộc khóa HMAC của từng kho ⇒ so tên cuộc trò chuyện (đã giải mã)
    r.sourceId, r.externalId ?? null, r.kind, r.sensitivity, r.conversationTitle ?? null,
  ])).sort();
}

describe("InboxStore: nhập lũy đẳng, gộp khác-đường ±90 s (mục 6)", () => {
  it("chế độ RAM khi tắt lưu bền; ack durable=false", async () => {
    const s = await mem();
    expect(s.mode).toBe("memory");
    expect(s.memoryReason).toBe("persist-off");
    const r = s.ingest(input());
    expect(r).toMatchObject({ outcome: "stored", durable: false });
    expect(r.itemId).toMatch(/^[0-9a-f]{32}$/);
    ok(s);
  });

  it("id ổn định theo (sourceId, externalId); phát lại ⇒ replayed, không nhân đôi", async () => {
    const s = await mem();
    const a = input({ externalId: "x|1|123" });
    const r1 = s.ingest(a);
    const r2 = s.ingest({ ...a });
    expect(r2).toMatchObject({ outcome: "replayed", itemId: r1.itemId });
    expect(s.query({ filter: "all", limit: 50 }).counts.total).toBe(1);
    const s2 = await mem();
    expect(s2.ingest({ ...a }).itemId).toBe(r1.itemId); // ổn định qua phiên (không phụ thuộc khóa)
    ok(s);
  });

  it("item mới ghi verdict 'pending' TRƯỚC khi quyết; recordDecision cập nhật verdict và chuỗi decisions", async () => {
    const s = await mem();
    const { itemId } = s.ingest(input());
    expect(s.get(itemId!)!.decision.verdict).toBe("pending");
    expect(s.listPending().map((x) => x.id)).toEqual([itemId]);
    const ctx = { at: T0, dnd: true, dndOwners: ["user"], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
    const d1 = s.recordDecision(itemId!, { at: T0, verdict: "hold", priority: 3, score: 30, reasons: [{ code: "dnd" }], ctx });
    const d2 = s.recordDecision(itemId!, { at: T0 + 1, verdict: "show", surface: "notice", priority: 3, score: 30, reasons: [{ code: "default-show" }], ctx: { ...ctx, dnd: false } });
    expect([d1.seq, d2.seq]).toEqual([1, 2]);
    expect(s.decisions(itemId!).map((d) => d.verdict)).toEqual(["hold", "show"]);
    expect(s.get(itemId!)!.decision).toMatchObject({ seq: 2, verdict: "show", surface: "notice" });
    expect(s.listPending()).toEqual([]);
    const c = s.counters("windows-toast", utcDay(T0));
    expect(c).toMatchObject({ received: 1, storedNew: 1, decidedHold: 1, decidedShow: 0, released: 1 });
    expect(() => s.recordDecision(itemId!, { ...d2, verdict: "pending" })).toThrow();
    ok(s);
  });

  it("P7: khác đường ≤ 90 s ⇒ gộp; 91 s ⇒ không; bản API (kênh giàu hơn) thắng nội dung, ghi nhớ cả hai kênh", async () => {
    const s = await mem();
    const a = input({ receivedAt: T0 });
    const ra = s.ingest(a);
    const rb = s.ingest(apiCopy(a, 90_000));
    expect(rb).toMatchObject({ outcome: "merged", itemId: ra.itemId });
    const it1 = s.get(ra.itemId!)!;
    expect(it1.channels).toEqual(["api", "windows-toast"]);
    expect(it1.title).toBe(a.title + " (đủ)");
    expect(it1.deepLink).toEqual({ kind: "uri", uri: "https://chat.zalo.me/x" });
    expect(it1.receivedAt).toBe(T0);
    // tra được bằng id của bản gộp (alias)
    expect(s.get(rb.itemId!)!.id).toBe(ra.itemId);
    const c = input({ receivedAt: T0 });
    s.ingest(c);
    expect(s.ingest(apiCopy(c, 91_000)).outcome).toBe("stored");
    ok(s);
  });

  it("P7: cùng đường cùng chữ (hai tin 'ok' thật) ⇒ KHÔNG gộp; khác người gửi ⇒ không gộp", async () => {
    const s = await mem();
    const a = input({ title: "ok", preview: "ok", matchText: "ok", receivedAt: T0 });
    s.ingest(a);
    expect(s.ingest({ ...a, externalId: "toast-ok-2", receivedAt: T0 + 5_000 }).outcome).toBe("stored");
    expect(s.ingest(apiCopy(a, 1000, { sender: { name: "Người khác" } })).outcome).toBe("stored");
    expect(s.query({ filter: "all", limit: 50 }).items.length).toBe(3);
    ok(s);
  });

  it("P7: không có externalId cùng đường cùng giây ⇒ id trùng (giới hạn đã ghi); khác giây ⇒ hai item", async () => {
    const s = await mem();
    const a = input({ externalId: undefined, receivedAt: T0 });
    s.ingest(a);
    expect(s.ingest({ ...a, receivedAt: T0 + 400 }).outcome).toBe("replayed");
    expect(s.ingest({ ...a, receivedAt: T0 + 1500 }).outcome).toBe("stored");
    ok(s);
  });

  it("P7: tin nhạy cảm không bao giờ gộp với nhau; không lưu chữ; OTP chỉ RAM; ai_eligible=0", async () => {
    const s = await mem();
    const o1 = input({ sensitivity: "otp", title: "Mã OTP 123456", preview: "Mã OTP 123456", matchText: "Ma OTP 123456", otpCode: "123456", receivedAt: T0 + 2 * 3_600_000 - 5000 });
    const o2 = apiCopy(o1, 1000, { otpCode: "654321" });
    const r1 = s.ingest(o1); const r2 = s.ingest(o2);
    expect(r2.outcome).toBe("stored");
    const it1 = s.get(r1.itemId!)!;
    expect(it1).toMatchObject({ title: "", preview: "", sensitivity: "otp", aiEligible: false });
    expect(it1.sender).toBeUndefined();
    expect(s.otpCode(r1.itemId!)).toBe("123456");
    expect(s.otpCode(r2.itemId!)).toBe("654321");
    expect(JSON.stringify(s.exportAll())).not.toContain("123456");
    ok(s);
  });

  it("P7: toast bị cắt '…' gộp được với bản API đủ chữ (cùng tiền tố 48 ký tự)", async () => {
    const s = await mem();
    const full = "Chào anh, chiều nay họp dự án lúc ba giờ ở phòng lớn tầng năm nhé, nhớ mang laptop";
    const toast = input({ matchText: full.slice(0, 60) + "…", receivedAt: T0 });
    const r1 = s.ingest(toast);
    expect(s.ingest(apiCopy(toast, 2000, { matchText: full })).itemId).toBe(r1.itemId);
    ok(s);
  });

  it("P7: bắc cầu A–B–C (80 s, 80 s): so với item sớm nhất ⇒ C không gộp vào A", async () => {
    const s = await mem();
    const a = input({ receivedAt: T0 });
    const ra = s.ingest(a);
    const b = apiCopy(a, 80_000);
    expect(s.ingest(b).itemId).toBe(ra.itemId);
    const c = { ...apiCopy(a, 160_000), sourceId: "zalo:imap", channel: "imap" as const, externalId: "imap-1" };
    expect(s.ingest(c).outcome).toBe("stored");
    ok(s);
  });

  it("P8: bản gộp đến sau không hồi sinh item đã handled/dismissed; channels hợp nhất; remind không nhân đôi", async () => {
    const s = await mem();
    const a = input({ receivedAt: T0, priority: 4 });
    const { itemId } = s.ingest(a);
    s.setRemind(itemId!, { count: 1, nextAt: T0 + 900_000 });
    s.setState(itemId!, "handled");
    s.ingest(apiCopy(a, 3000));
    const it1 = s.get(itemId!)!;
    expect(it1.state).toBe("handled");
    expect(it1.channels).toEqual(["api", "windows-toast"]);
    expect(it1.remind).toEqual({ count: 1, nextAt: T0 + 900_000 });
    ok(s);
  });

  it("đọc ở nguồn: markReadAtSource và alreadyReadAtSource chuyển new→read, không đụng handled", async () => {
    const s = await mem();
    const a = input({ externalId: "e1" }); const b = input({ externalId: "e2" });
    const ra = s.ingest(a); const rb = s.ingest(b);
    s.setState(rb.itemId!, "handled");
    expect(s.markReadAtSource("windows-toast", ["e1", "e2", "khong-co"])).toBe(1);
    expect(s.get(ra.itemId!)!.state).toBe("read");
    expect(s.get(rb.itemId!)!.state).toBe("handled");
    const c = s.ingest(input({ alreadyReadAtSource: true }));
    expect(s.get(c.itemId!)!.state).toBe("read");
    ok(s);
  });

  it("đầu vào hỏng ⇒ rejected (đếm theo mã), không ném", async () => {
    const s = await mem();
    expect(s.ingest(input({ kind: "bogus" as never })).outcome).toBe("rejected");
    expect(s.ingest(input({ receivedAt: Number.NaN })).outcome).toBe("rejected");
    expect(s.ingest(input({ sourceId: "" })).outcome).toBe("rejected");
    expect(s.ingest(input({ priority: 9 as never })).outcome).toBe("rejected");
    const c = s.counters("windows-toast", utcDay(T0));
    expect(c.rejected).toBe(3);
    ok(s);
  });

  it("receivedAt bị kẹp ≤ now + 60 s", async () => {
    const clock = fakeClock(T0);
    const s = await mem(clock);
    const r = s.ingest(input({ receivedAt: T0 + 3_600_000 }));
    expect(s.get(r.itemId!)!.receivedAt).toBe(T0 + 60_000);
  });

  it("P3 lũy đẳng: nhập luồng S hai lần ⇒ trạng thái như một lần; chỉ replayed tăng", async () => {
    const seed = 1234;
    const g = genEvents(mulberry32(seed), 600);
    const s = await mem();
    for (const e of g.events) s.ingest(e.input);
    const sig1 = signature(s);
    const before = s.counters("windows-toast", utcDay(T0));
    for (const e of g.events) s.ingest(e.input);
    expect(signature(s)).toEqual(sig1);
    const after = s.counters("windows-toast", utcDay(T0));
    expect(after.storedNew).toBe(before.storedNew);
    expect(after.merged).toBe(before.merged);
    ok(s);
  });

  it("P4 giao hoán: mọi hoán vị (8 hạt giống) cho cùng tập item và cùng nội dung hợp nhất", async () => {
    const g = genEvents(mulberry32(42), 400);
    const ref = await mem();
    for (const e of g.events) ref.ingest(e.input);
    const want = signature(ref);
    for (let seed = 1; seed <= 8; seed++) {
      const s = await mem();
      for (const e of shuffle(g.events, mulberry32(seed))) s.ingest(e.input);
      const got = signature(s);
      expect(got, `hạt giống ${seed}`).toEqual(want);
      ok(s);
      s.close();
    }
  }, 120_000);

  it("P1 bảo toàn: 5 000 sự kiện xáo trộn ⇒ mỗi bản sao có mặt đúng một lần trong items ∪ aliases; I1–I3", async () => {
    for (const seed of [7, 99]) {
      const rnd = mulberry32(seed);
      const g = genEvents(rnd, 5000);
      const s = await mem();
      const ids = new Map<string, string>();
      for (const e of shuffle(g.events, rnd)) {
        const r = s.ingest(e.input);
        if (e.role === "bad") { expect(r.outcome, `seed ${seed}`).toBe("rejected"); continue; }
        ids.set(e.input.sourceId + "|" + e.input.externalId, r.itemId!);
      }
      const all = s.exportAll({ includeAliases: true });
      expect(all.length, `seed ${seed}`).toBe(g.logicals);
      const seen = new Map<string, number>();
      for (const r of all) for (const id of [r.id, ...r.aliases]) seen.set(id, (seen.get(id) ?? 0) + 1);
      expect([...seen.values()].every((n) => n === 1)).toBe(true);
      expect(seen.size).toBe(g.logicals + g.copies);
      const tot = s.totals();
      expect(tot).toMatchObject({ received: g.events.length, storedNew: g.logicals, merged: g.copies, replayed: g.dups, rejected: g.bad });
      ok(s);
      s.close();
    }
  }, 120_000);

  it("P5 con trỏ cùng giao dịch: lỗi ngay trước COMMIT ⇒ con trỏ không tiến, item không có; thử lại ⇒ cả hai có", async () => {
    const s = await mem();
    const batch: IngestInput[] = [input({ sourceId: "gmail:acc1", channel: "api", externalId: "m1" }), input({ sourceId: "gmail:acc1", channel: "api", externalId: "m2" })];
    s.ingestBatch("gmail:acc1", [batch[0]], { cursor: "h-100" });
    expect(s.cursor("gmail:acc1")).toBe("h-100");
    s.debugSetBeforeCommit(() => { throw new Error("mất điện giả"); });
    expect(() => s.ingestBatch("gmail:acc1", [batch[1]], { cursor: "h-200" })).toThrow("mất điện giả");
    s.debugSetBeforeCommit(undefined);
    expect(s.cursor("gmail:acc1")).toBe("h-100");
    expect(s.query({ filter: "all", limit: 10 }).items.length).toBe(1);
    expect(s.totals().received).toBe(1);
    s.ingestBatch("gmail:acc1", [batch[1]], { cursor: "h-200" });
    expect(s.cursor("gmail:acc1")).toBe("h-200");
    expect(s.query({ filter: "all", limit: 10 }).items.length).toBe(2);
    ok(s);
  });

  it("P6 ngủ 8 giờ: đồng hồ nhảy 8 h, catch-up trả cùng tập hai lần ⇒ một lần ghi; 'bỏ lỡ' (hold) đếm đúng", async () => {
    const clock = fakeClock(T0);
    const s = await mem(clock);
    const sleepStart = clock.now();
    clock.advance(8 * 3_600_000);
    const missed = Array.from({ length: 30 }, (_, i) => input({ sourceId: "gmail:acc1", channel: "api", reliability: "high", externalId: `sleep-${i}`, receivedAt: sleepStart + i * 900_000, priority: 3 }));
    const r1 = s.ingestBatch("gmail:acc1", missed, { cursor: "after-sleep" });
    const r2 = s.ingestBatch("gmail:acc1", missed, { cursor: "after-sleep" });
    expect(r1.every((r) => r.outcome === "stored")).toBe(true);
    expect(r2.every((r) => r.outcome === "replayed")).toBe(true);
    const ctx = { at: clock.now(), dnd: false, dndOwners: [], locked: true, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
    for (const p of s.listPending()) s.recordDecision(p.id, { at: clock.now(), verdict: "hold", priority: 3, score: 0, reasons: [{ code: "locked" }], ctx });
    expect(s.query({ filter: "all", limit: 100 }).counts.held).toBe(30);
    expect(s.listPending()).toEqual([]);
    ok(s);
  });
});

describe("InboxStore: truy vấn, đếm, trạng thái", () => {
  async function seeded() {
    const clock = fakeClock(T0 + 3_600_000);
    const s = await mem(clock);
    const mk = (o: Partial<IngestInput>) => s.ingest(input(o)).itemId!;
    const ids = {
      urgent: mk({ priority: 4, receivedAt: T0 + 1000, title: "Sếp gọi gấp", matchText: "sep goi gap" }),
      person: mk({ priority: 2, receivedAt: T0 + 2000, kind: "message", title: "Hẹn cà phê", matchText: "hen ca phe" }),
      mail: mk({ priority: 2, receivedAt: T0 + 3000, kind: "email", title: "Báo cáo quý", matchText: "bao cao quy", sender: { name: "Phòng Kế toán" } }),
      sys: mk({ priority: 1, receivedAt: T0 + 4000, kind: "system", title: "Cập nhật Windows", matchText: "cap nhat windows", sender: undefined }),
      silent: mk({ priority: 2, receivedAt: T0 + 5000, title: "Nhóm ồn ào", matchText: "nhom on ao" }),
      done: mk({ priority: 3, receivedAt: T0 + 6000, title: "Đã xong", matchText: "da xong" }),
    };
    s.setSilenced(ids.silent, true);
    s.setState(ids.done, "handled");
    return { s, ids, clock };
  }

  it("lọc urgent/people/work/other/silenced; mặc định ẩn handled/dismissed; sắp theo mức rồi thời gian", async () => {
    const { s, ids } = await seeded();
    const q = (filter: "all" | "urgent" | "people" | "work" | "other" | "silenced", includeHandled = false) =>
      s.query({ filter, limit: 50, includeHandled }).items.map((x) => x.id);
    expect(q("all")).toEqual([ids.urgent, ids.mail, ids.person, ids.sys]);
    expect(q("urgent")).toEqual([ids.urgent]);
    expect(q("people")).toEqual([ids.urgent, ids.person]);
    expect(q("work")).toEqual([ids.mail]);
    expect(q("other")).toEqual([ids.sys]);
    expect(q("silenced")).toEqual([ids.silent]);
    expect(q("all", true)).toContain(ids.done);
    ok(s);
  });

  it("đếm: total/unread/urgentUnread/silenced/held; phân trang limit/offset", async () => {
    const { s, ids } = await seeded();
    s.setState(ids.person, "read");
    const r = s.query({ filter: "all", limit: 2, offset: 1 });
    expect(r.items.length).toBe(2);
    expect(r.total).toBe(4);
    expect(r.counts).toEqual({ total: 5, unread: 3, urgentUnread: 1, silenced: 1, held: 0 });
    expect(s.query({ filter: "all", limit: 2, offset: 4 }).items).toEqual([]);
  });

  it("tìm chữ không dấu qua chỉ mục RAM (không FTS5); khớp tên người gửi", async () => {
    const { s, ids } = await seeded();
    expect(s.query({ filter: "all", text: "bao cao", limit: 10 }).items.map((x) => x.id)).toEqual([ids.mail]);
    expect(s.query({ filter: "all", text: "KẾ TOÁN", limit: 10 }).items.map((x) => x.id)).toEqual([ids.mail]);
    expect(s.query({ filter: "all", text: "không có gì", limit: 10 }).items).toEqual([]);
    const late = s.ingest(input({ title: "Bảo hiểm", matchText: "bao hiem" })).itemId!;
    expect(s.query({ filter: "all", text: "hiểm", limit: 10 }).items.map((x) => x.id)).toEqual([late]);
    expect(s.db().get("SELECT name FROM sqlite_master WHERE sql LIKE '%fts%'")).toBeUndefined();
  });

  it("hoãn: ẩn khỏi danh sách tới hạn; takeDueSnoozes trả đúng một lần; đồng hồ lùi không nhả sớm", async () => {
    const { s, ids, clock } = await seeded();
    const until = clock.now() + 3_600_000;
    s.snooze(ids.person, until);
    expect(s.query({ filter: "all", limit: 50 }).items.map((x) => x.id)).not.toContain(ids.person);
    expect(s.get(ids.person)!.snoozedUntil).toBe(until);
    clock.advance(-7_200_000);
    expect(s.takeDueSnoozes()).toEqual([]);
    clock.set(until);
    expect(s.takeDueSnoozes().map((x) => x.id)).toEqual([ids.person]);
    expect(s.takeDueSnoozes()).toEqual([]);
    expect(s.query({ filter: "all", limit: 50 }).items.map((x) => x.id)).toContain(ids.person);
  });

  it("im lặng cuộc trò chuyện và mute theo nguồn được lưu", async () => {
    const s = await mem();
    const r = s.ingest(input({ conversation: { key: "zalo|nhom-1", kind: "group", keyQuality: "derived", title: "Nhóm 1" } }));
    const item = s.get(r.itemId!)!;
    expect(item.conversationId).toMatch(/^[0-9a-f]{32}$/);
    s.muteConversation(item.conversationId!, "forever");
    expect(s.conversation(item.conversationId!)).toMatchObject({ mutedForever: true, title: "Nhóm 1", keyQuality: "derived", kind: "group" });
    s.setMute("app", "Zalo.App", "snooze", T0 + 1000);
    expect(s.activeMutes(T0)).toEqual([{ scope: "app", target: "Zalo.App", mode: "snooze", until: T0 + 1000 }]);
    expect(s.activeMutes(T0 + 1000)).toEqual([]);
  });
});
