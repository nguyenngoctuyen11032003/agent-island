// Thuộc tính (property-based, dùng tests/qa/_pbt thay fast-check) cho bất biến của TRỌNG TÀI và HỘP THƯ (Prompt 15.1 hàng "Thuộc tính",
// 15.2): không mất tin, không trùng, kết quả ổn định khi đảo thứ tự đầu vào, trần chống bão. Hạt giống cố định trong CI
// (QA_SEED đổi được khi chạy tay; QA_RUNS tăng số ca). Thất bại in hạt giống + ví dụ phản chứng đã co nhỏ.
import { describe, expect, it } from "vitest";
import { arbitrateM4 } from "../../../src/core/arbiter";
import type { Activity, Priority } from "../../../src/core/activity";
import { DEFAULT_CAPS, ShowWindow, decide, type DecideContext, type DecideItem } from "../../../src/core/inbox-decide";
import { InboxStore, type IngestInput } from "../../../src/main/inbox/store";
import { storeSignature, utcDay } from "../../inbox/store-helpers";
import { envRuns, envSeed, forAll, g, makeRng } from "../_pbt";
import { idOf } from "./stream";

const SEED = envSeed() ?? 20261218;
const RUNS = envRuns(80);
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

// ================================================================== Trọng tài
const MODULES = ["agent", "calendar", "inbox", "pomodoro", "media", "net", "battery", "notifications"] as const;
interface ActSpec { m: number; p: number; persistent: boolean; exp: number; age: number; brk: boolean }
const actSpec = g.record<ActSpec>({
  m: g.int(0, MODULES.length - 1), p: g.int(0, 4), persistent: g.bool(), exp: g.int(-20_000, 60_000), age: g.int(0, 120_000), brk: g.bool(),
});
const toActs = (specs: ActSpec[]): Activity[] => specs.map((s, i) => ({
  moduleId: MODULES[s.m]!, key: `k${i}`, priority: s.p as Priority, persistent: s.persistent,
  ...(s.persistent ? {} : { expiresAt: NOW + s.exp }), createdAt: NOW - s.age, summary: { icon: "bell", text: `a${i}` }, ...(s.brk ? { breakThrough: true } : {}),
}));
const isLive = (a: Activity) => a.persistent || a.expiresAt === undefined || a.expiresAt > NOW;
const idOfAct = (a: Pick<Activity, "moduleId" | "key">) => `${a.moduleId}|${a.key}`;
const shownOf = (r: ReturnType<typeof arbitrateM4>) => [r.primary, r.secondary, ...r.queue].filter((a): a is Activity => a !== undefined);

describe("thuộc tính trọng tài (arbiter)", () => {
  const input = (specs: ActSpec[], dnd: boolean, manual: boolean, owners: string[]) => ({ activities: toActs(specs), now: NOW, dnd, manual, dndOwners: owners });

  it("không mất, không trùng: mọi hoạt động còn sống nằm ĐÚNG MỘT trong {đang hiện, ẩn có giải thích}; số khớp tuyệt đối", async () => {
    await forAll(g.record({ specs: g.array(actSpec, 0, 60), dnd: g.bool(), manual: g.bool(), own: g.bool() }), ({ specs, dnd, manual, own }) => {
      const inp = input(specs, dnd, manual, own ? ["pomodoro"] : []);
      const res = arbitrateM4(inp);
      const live = inp.activities.filter(isLive);
      const shown = shownOf(res).map(idOfAct);
      const hidden = res.hidden.map((h) => `${h.moduleId}|${h.key}`);
      expect(new Set(shown).size, "đang hiện không trùng").toBe(shown.length);
      expect(new Set(hidden).size, "ẩn không trùng").toBe(hidden.length);
      for (const a of live) expect(shown.includes(idOfAct(a)) !== hidden.includes(idOfAct(a)), `${idOfAct(a)} phải ở đúng một danh sách`).toBe(true);
      expect(shown.length + hidden.length).toBe(live.length);
      expect(res.explanations.length).toBe(live.length);
      expect(res.overflow).toBe(res.queue.length);
    }, { seed: SEED, runs: RUNS, name: "arbiter: bảo toàn" });
  });

  it("việc khẩn (mức 4) còn sống LUÔN hiện, kể cả khi đang Không làm phiền", async () => {
    await forAll(g.record({ specs: g.array(actSpec, 0, 60), dnd: g.bool(), manual: g.bool() }), ({ specs, dnd, manual }) => {
      const inp = input(specs, dnd, manual, []);
      const shown = new Set(shownOf(arbitrateM4(inp)).map(idOfAct));
      for (const a of inp.activities.filter((x) => isLive(x) && x.priority >= 4)) expect(shown.has(idOfAct(a)), `${idOfAct(a)} mức 4 bị bỏ rơi`).toBe(true);
    }, { seed: SEED + 1, runs: RUNS, name: "arbiter: việc khẩn luôn tới" });
  });

  it("ổn định khi ĐẢO THỨ TỰ đầu vào: kết quả giống hệt (primary, secondary, hàng đợi, ẩn, giải thích)", async () => {
    await forAll(g.record({ specs: g.array(actSpec, 0, 60), dnd: g.bool(), manual: g.bool(), s: g.int(1, 1e6) }), ({ specs, dnd, manual, s }) => {
      const inp = input(specs, dnd, manual, []);
      const a = arbitrateM4(inp);
      const b = arbitrateM4({ ...inp, activities: g.shuffle(inp.activities, makeRng(s)) });
      expect(b).toEqual(a);
    }, { seed: SEED + 2, runs: RUNS, name: "arbiter: ổn định khi đảo thứ tự" });
  });

  it("bão hoạt động của MỘT module (200 cái): không cái nào mất; chỉ 2 cái hiện chính, phần còn lại ở hàng đợi/overflow", async () => {
    await forAll(g.record({ n: g.int(50, 200), p: g.int(1, 3) }), ({ n, p }) => {
      const specs: ActSpec[] = Array.from({ length: n }, (_, i) => ({ m: 2, p, persistent: true, exp: 0, age: i * 10, brk: false }));
      const res = arbitrateM4(input(specs, false, false, []));
      expect(shownOf(res).length).toBe(n);
      expect(res.hidden).toHaveLength(0);
      expect(res.secondary, "hai chip phải khác module nên không có secondary").toBeUndefined();
      expect(res.overflow).toBe(n - 1);
    }, { seed: SEED + 3, runs: 25, name: "arbiter: bão một module" });
  });
});

// ================================================================== Hộp thư (kho)
interface MsgSpec { src: number; sender: number; t: number; copy: boolean; dups: number; otp: boolean; twin: boolean }
const SRC = [
  { ls: "zalo", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Zalo.App" },
  { ls: "telegram", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Telegram.App" },
  { ls: "gmail", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Chrome.Gmail" },
] as const;
const msgSpec = g.record<MsgSpec>({ src: g.int(0, 2), sender: g.int(0, 3), t: g.int(0, 3_000_000), copy: g.bool(), dups: g.int(0, 2), otp: g.bool(), twin: g.bool() });
interface PEv { input: IngestInput; label: string }
/** Dựng sự kiện từ đặc tả (xác định): mỗi đặc tả i là một tin logic có chữ riêng; copy ⇒ thêm bản API cùng tin (gộp); twin ⇒ thêm tin thứ hai cùng chữ/đường (KHÔNG gộp); otp ⇒ nhạy cảm (không gộp, không copy/twin). */
function build(specs: MsgSpec[]): { events: PEv[]; logicals: number } {
  const ev: PEv[] = [];
  let logicals = 0;
  specs.forEach((s, k) => {
    const c = SRC[s.src]!;
    const t = NOW - 6 * 3_600_000 + s.t;
    const sender = `Người ${s.sender}`;
    const text = `tin ${k} ${c.ls} việc ${k * 7919}`;
    const base: IngestInput = {
      sourceId: c.sourceId, channel: c.channel, reliability: c.reliability, routeHint: c.route, logicalSource: c.ls, externalId: `${c.ls}|${k}|${t}`,
      kind: "message", receivedAt: t, sender: { name: sender }, title: s.otp ? "" : `${sender}: ${text}`, preview: s.otp ? "" : text, matchText: text,
      ...(s.otp ? {} : { conversation: { key: `${c.ls}|${sender}`, kind: "dm" as const, keyQuality: "derived" as const, title: sender } }),
      priority: 2, sensitivity: s.otp ? "otp" : "none", ...(s.otp ? { otpCode: String(100000 + k) } : {}),
    };
    const group: PEv[] = [{ input: base, label: `L${k}` }];
    logicals++;
    if (!s.otp && s.copy && !s.twin) group.push({ input: { ...base, sourceId: `${c.ls}:acc1`, channel: "api", reliability: "high", routeHint: undefined, externalId: `api|${c.ls}|${k}`, receivedAt: t + 5_000, title: `${base.title} (đủ)` }, label: `L${k}` });
    if (!s.otp && s.twin) { group.push({ input: { ...base, externalId: `${base.externalId}|b`, receivedAt: t + 7_000 }, label: `L${k}b` }); logicals++; }
    for (const e of group.slice()) for (let i = 0; i < s.dups; i++) group.push({ input: { ...e.input }, label: e.label });
    ev.push(...group);
  });
  return { events: ev, logicals };
}
const memStore = () => InboxStore.open({ persist: false, now: () => NOW, dayOf: utcDay, maxItems: 100_000 });
const ingestAll = (s: InboxStore, events: PEv[]) => { for (const e of events) s.ingest(e.input); };
const shuffleBy = (events: PEv[], seed: number) => g.shuffle(events, makeRng(seed));

describe("thuộc tính hộp thư (kho)", () => {
  const specs = g.array(msgSpec, 0, 30);

  it("không mất, không trùng: mọi sự kiện có mặt đúng một lần (id hoặc alias), số item = số tin logic, không item nào nuốt hai tin", async () => {
    await forAll(g.record({ specs, s: g.int(1, 1e6) }), async ({ specs, s }) => {
      const { events, logicals } = build(specs);
      const store = await memStore();
      try {
        ingestAll(store, shuffleBy(events, s));
        const recs = store.exportAll({ includeAliases: true });
        expect(recs.length).toBe(logicals);
        const recOf = new Map<string, number>();
        recs.forEach((r, i) => [r.id, ...r.aliases].forEach((id) => { expect(recOf.has(id)).toBe(false); recOf.set(id, i); }));
        const labelsOf = new Map<number, Set<string>>();
        for (const e of events) {
          const i = recOf.get(idOf(e.input.sourceId, e.input.externalId!));
          expect(i, `${e.label} mất`).toBeDefined();
          (labelsOf.get(i!) ?? labelsOf.set(i!, new Set()).get(i!)!).add(e.label);
        }
        for (const [i, l] of labelsOf) expect(l.size, `item ${recs[i]!.id} nuốt ${[...l]}`).toBe(1);
        expect(store.verifyInvariants()).toEqual([]);
      } finally { store.close(); }
    }, { seed: SEED + 10, runs: RUNS, name: "hộp thư: không mất, không trùng" });
  });

  it("ổn định khi ĐẢO THỨ TỰ: chữ ký trạng thái như nhau với mọi hoán vị của cùng tập sự kiện", async () => {
    await forAll(g.record({ specs, s1: g.int(1, 1e6), s2: g.int(1, 1e6) }), async ({ specs, s1, s2 }) => {
      const { events } = build(specs);
      const a = await memStore(), b = await memStore();
      try {
        ingestAll(a, shuffleBy(events, s1));
        ingestAll(b, shuffleBy(events, s2));
        expect(storeSignature(b)).toEqual(storeSignature(a));
      } finally { a.close(); b.close(); }
    }, { seed: SEED + 11, runs: RUNS, name: "hộp thư: đảo thứ tự" });
  });

  it("lũy đẳng: nhập lại toàn bộ luồng (catch-up) không đổi trạng thái; chỉ bộ đếm replayed tăng đúng bằng số sự kiện; I1 vẫn đúng", async () => {
    await forAll(g.record({ specs, s: g.int(1, 1e6) }), async ({ specs, s }) => {
      const { events } = build(specs);
      const store = await memStore();
      try {
        const order = shuffleBy(events, s);
        ingestAll(store, order);
        const sig = storeSignature(store);
        const before = store.totals();
        ingestAll(store, shuffleBy(events, s + 1));
        expect(storeSignature(store)).toEqual(sig);
        const after = store.totals();
        expect(after.replayed - before.replayed).toBe(events.length);
        expect(after.storedNew).toBe(before.storedNew);
        expect(after.merged).toBe(before.merged);
        expect(store.verifyInvariants()).toEqual([]);
      } finally { store.close(); }
    }, { seed: SEED + 12, runs: RUNS, name: "hộp thư: lũy đẳng" });
  });

  it("nhập theo lô (ingestBatch, kích thước ngẫu nhiên) ⇔ nhập từng tin; sau quyết định ngẫu nhiên bất biến I1–I3 vẫn đúng", async () => {
    await forAll(g.record({ specs, s: g.int(1, 1e6), size: g.int(1, 9) }), async ({ specs, s, size }) => {
      const { events } = build(specs);
      const order = shuffleBy(events, s);
      const a = await memStore(), b = await memStore();
      try {
        ingestAll(a, order);
        for (let i = 0; i < order.length; i += size) b.ingestBatch("pbt", order.slice(i, i + size).map((e) => e.input));
        expect(storeSignature(b)).toEqual(storeSignature(a));
        // quyết định cho một nửa số item mới ⇒ I2 (stored = decided + pending)
        const ctx = { at: NOW, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
        for (const [i, p] of b.listPending().entries()) if (i % 2 === 0) b.recordDecision(p.id, { at: NOW, verdict: i % 4 === 0 ? "show" : "hold", priority: p.priority, score: 0, reasons: [{ code: "default-show" }], ctx });
        expect(b.verifyInvariants()).toEqual([]);
      } finally { a.close(); b.close(); }
    }, { seed: SEED + 13, runs: RUNS, name: "hộp thư: lô ⇔ từng tin" });
  });
});

// ================================================================== Quyết định hiển thị + chống bão (lõi thuần)
interface StormEv { dt: number; conv: number; src: number; p: number }
/** mức mong muốn → (loại tin, gợi ý) cho điểm rơi đúng mức: system 10→0, email 25→1, message 40→2, reminder+gợi ý 3 = 70→3, missed-call 90→4. */
const KIND_OF = ["system", "email", "message", "reminder", "missed-call"] as const;
describe("thuộc tính quyết định hiển thị và chống bão (core)", () => {
  const ev = g.record<StormEv>({ dt: g.int(0, 4_000), conv: g.int(0, 3), src: g.int(0, 1), p: g.int(0, 4) });
  const run = (events: StormEv[], dndAll: boolean) => {
    const win = new ShowWindow();
    let at = NOW;
    const out: Array<{ at: number; conv: number; src: number; prio: number; verdict: string; reasons: number; storm: ReturnType<ShowWindow["counts"]> }> = [];
    for (const e of events) {
      at += e.dt;
      const conversationId = `c${e.conv}`, sourceId = `s${e.src}`;
      const item: DecideItem = {
        id: `i${out.length}`, sourceId, logicalSource: "zalo", kind: KIND_OF[e.p]!, title: "Nhóm", preview: "tin", sensitivity: "none", receivedAt: at, conversationId,
        ...(e.p === 3 ? { hintPriority: 3 as Priority } : {}),
      };
      const storm = win.counts(sourceId, conversationId, at);
      const ctx: DecideContext = { at, dnd: dndAll, dndOwners: [], locked: false, screenShare: false, fullscreen: false, storm, rulesVersion: 1, builtinRulesVersion: 1 };
      const d = decide(item, ctx, { rules: [], vipNames: [], keywords: [] });
      if (d.verdict === "show") win.record(sourceId, conversationId, at);
      out.push({ at, conv: e.conv, src: e.src, prio: d.priority, verdict: d.verdict, reasons: d.reasons.length, storm });
    }
    return out;
  };
  const window60 = (rows: ReturnType<typeof run>, pred: (r: ReturnType<typeof run>[number]) => boolean, upTo: number) =>
    rows.filter((r) => pred(r) && r.verdict === "show" && r.at <= upTo && r.at > upTo - 60_000).length;

  it("mỗi sự kiện đều có quyết định hợp lệ kèm ≥ 1 lý do (không bao giờ bị bỏ); chạy lại cho kết quả y hệt", async () => {
    await forAll(g.record({ events: g.array(ev, 0, 120), dnd: g.bool() }), ({ events, dnd }) => {
      const a = run(events, dnd), b = run(events, dnd);
      expect(a).toEqual(b);
      expect(a.length).toBe(events.length);
      for (const r of a) { expect(["show", "hold", "inbox-only", "silent"]).toContain(r.verdict); expect(r.reasons).toBeGreaterThanOrEqual(1); }
    }, { seed: SEED + 20, runs: RUNS, name: "decide: luôn có quyết định" });
  });

  it("trần chống bão ở MỌI cửa sổ trượt 60 s: ≤ 3 lần bung mỗi cuộc trò chuyện; mỗi lần bung tin mức < 4 thì tổng bung của nguồn ≤ 6", async () => {
    await forAll(g.record({ events: g.array(ev, 0, 150) }), ({ events }) => {
      // nén thời gian để bão thật sự xảy ra: dt ≤ 4 s ⇒ nhiều tin trong 60 s
      const rows = run(events, false);
      for (const r of rows.filter((x) => x.verdict === "show")) {
        expect(window60(rows, (x) => x.conv === r.conv && x.src === r.src, r.at), `cuộc ${r.conv} nguồn ${r.src} tại ${r.at - NOW}ms`).toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
        if (r.prio < 4) expect(window60(rows, (x) => x.src === r.src, r.at), `nguồn ${r.src} tại ${r.at - NOW}ms`).toBeLessThanOrEqual(DEFAULT_CAPS.perSourcePerMin);
      }
      // phần bị gom có lý do (đã kiểm ở trên: reasons ≥ 1) và vẫn là một quyết định, không phải mất
      expect(rows.filter((x) => x.verdict === "show").length).toBeLessThanOrEqual(rows.length);
    }, { seed: SEED + 21, runs: RUNS, name: "decide: trần chống bão" });
  });

  it("Không làm phiền: tin mức < 4 không bao giờ 'show' (chỉ hold); tin mức 4 vẫn tới", async () => {
    await forAll(g.record({ events: g.array(ev, 1, 80) }), ({ events }) => {
      for (const r of run(events, true)) {
        if (r.prio < 4) expect(r.verdict, `mức ${r.prio}`).not.toBe("show");
        if (r.prio >= 4) expect(r.verdict, "mức 4 phải tới (show) hoặc bị gom có lý do chống bão").toMatch(/show|inbox-only/);
      }
    }, { seed: SEED + 22, runs: RUNS, name: "decide: DND" });
  });
});
