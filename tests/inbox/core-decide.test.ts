import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAPS, decide, explain, REASON_CODES, scoreToPriority, ShowWindow, toDecideItem,
  type DecideContext, type DecideItem, type DecideRules, type InboxRule,
} from "../../src/core/inbox-decide";
import { normalize } from "../../src/core/inbox-normalize";
import type { Decision, InboxKind, ReasonCode } from "../../src/core/inbox-types";
import { mulberry32 } from "./helpers/source-contract";

const NOW = Date.UTC(2026, 11, 17, 8, 0, 0);
const ctx = (p: Partial<DecideContext> = {}): DecideContext => ({
  at: NOW, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1, ...p,
});
const item = (p: Partial<DecideItem> = {}): DecideItem => ({
  id: "i1", sourceId: "windows-toast", logicalSource: "zalo", aumid: "Zalo.App", kind: "message", conversationId: "c1",
  senderKey: "s1", senderName: "Nguyễn Văn An", title: "", preview: "Chiều nay họp lúc 3 giờ nhé", sensitivity: "none",
  receivedAt: NOW, ...p,
});
const RULES: DecideRules = { rules: [], vipNames: [], keywords: [] };
const codes = (d: Decision) => d.reasons.map((r) => r.code);

describe("điểm và mức", () => {
  it("scoreToPriority đơn điệu, kẹp 0..4", () => {
    expect([-50, 0, 19, 20, 34, 35, 59, 60, 84, 85, 500].map(scoreToPriority)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("tin thường ⇒ show compact, lý do default-show", () => {
    const d = decide(item(), ctx(), RULES);
    expect(d).toMatchObject({ seq: 1, at: NOW, verdict: "show", surface: "compact", priority: 2 });
    expect(codes(d)).toEqual(["default-show"]);
  });
  it("email thường ⇒ inbox-only, badge, default-inbox-only", () => {
    const d = decide(item({ kind: "email" }), ctx(), RULES);
    expect(d).toMatchObject({ verdict: "inbox-only", surface: "badge", priority: 1 });
    expect(codes(d)).toEqual(["default-inbox-only"]);
  });
  it("tín hiệu tăng: VIP, từ khóa, mention, cùng người lần 2 trong 2 phút, cuộc gọi nhỡ, cuộc gọi, lịch sắp tới, agent xin quyền", () => {
    const base = decide(item(), ctx(), RULES).score;
    const vip = decide(item(), ctx(), { ...RULES, vipNames: ["Văn An"] });
    expect(codes(vip)).toContain("vip"); expect(vip.score).toBeGreaterThan(base); expect(vip.priority).toBe(3); expect(vip.surface).toBe("notice");
    const kw = decide(item({ preview: "Gấp: server sập" }), ctx(), { ...RULES, keywords: ["gấp"] });
    expect(codes(kw)).toContain("keyword"); expect(kw.score).toBeGreaterThan(base);
    expect(codes(decide(item({ mentionsMe: true }), ctx(), RULES))).toContain("mention");
    const rep = decide(item(), ctx({ recentFromSender2m: 1 }), RULES);
    expect(codes(rep)).toContain("repeat-sender"); expect(rep.score).toBeGreaterThan(base);
    expect(codes(decide(item(), ctx({ recentFromSender2m: 0 }), RULES))).not.toContain("repeat-sender");
    const mc = decide(item({ kind: "missed-call" }), ctx(), RULES);
    expect(codes(mc)).toContain("missed-call"); expect(mc.priority).toBe(4);
    const call = decide(item({ isCall: true }), ctx(), RULES);
    expect(codes(call)).toContain("call"); expect(call.priority).toBe(4);
    const cal = decide(item({ kind: "reminder", logicalSource: "calendar", hintPriority: 3 }), ctx(), RULES);
    expect(codes(cal)).toContain("calendar-soon"); expect(cal.priority).toBeGreaterThanOrEqual(3);
    const ag = decide(item({ kind: "agent", logicalSource: "agent", hintPriority: 4 }), ctx(), RULES);
    expect(codes(ag)).toContain("agent-permission"); expect(ag.priority).toBe(4);
  });
  it("tin agent: 'xong việc' không bao giờ vượt mức 2 dù gửi lặp/VIP/từ khóa; 'đang chờ' tối đa 3; chỉ xin quyền mới đạt 4", () => {
    const heavy = { vip: true, mentionsMe: true } as Partial<DecideItem>;
    const done = decide(item({ kind: "agent", logicalSource: "agent", hintPriority: 2, ...heavy }), ctx({ recentFromSender2m: 5 }), RULES);
    expect(done.priority).toBeLessThanOrEqual(2);
    const waiting = decide(item({ kind: "agent", logicalSource: "agent", hintPriority: 3, ...heavy }), ctx({ recentFromSender2m: 5 }), RULES);
    expect(waiting.priority).toBeLessThanOrEqual(3);
    expect(decide(item({ kind: "agent", logicalSource: "agent", hintPriority: 4 }), ctx(), RULES).priority).toBe(4);
  });
  it("tín hiệu giảm: quảng cáo, AUMID ồn, ít tương tác", () => {
    const base = decide(item(), ctx(), RULES).score;
    const promo = decide(item({ preview: "Flash sale giảm giá 50% hôm nay" }), ctx(), RULES);
    expect(codes(promo)).toContain("promo"); expect(promo.score).toBeLessThan(base); expect(promo.verdict).toBe("inbox-only");
    const noise = decide(item({ aumid: "Some.Noisy.App" }), ctx(), { ...RULES, noisyAumids: ["some.noisy.app"] });
    expect(codes(noise)).toContain("noise-aumid"); expect(noise.score).toBeLessThan(base);
    const low = decide(item(), ctx({ engagement: 0.02 }), RULES);
    expect(codes(low)).toContain("low-engagement"); expect(low.score).toBeLessThan(base);
  });
  it("tin nhạy cảm vẫn hiện (chip chép mã) nhưng có lý do sensitive-redacted; nguồn hỏng có source-degraded", () => {
    const d = decide(item({ sensitivity: "otp", preview: "" }), ctx({ sourceStatus: "degraded" }), RULES);
    expect(codes(d)).toEqual(expect.arrayContaining(["sensitive-redacted", "source-degraded"]));
  });
});

describe("ngữ cảnh: giữ lại nhưng không mất (P10 phần decide)", () => {
  it("DND/họp/tập trung/hồ sơ yên lặng/toàn màn hình/chia sẻ màn hình/khóa máy ⇒ hold với đúng lý do", () => {
    const cases: Array<[Partial<DecideContext>, ReasonCode]> = [
      [{ dnd: true, dndOwners: ["user"] }, "dnd"], [{ dnd: true, dndOwners: ["calendar"] }, "meeting"], [{ dnd: true, dndOwners: ["pomodoro"] }, "focus"],
      [{ quietProfile: true, profileId: "movie" }, "profile:quiet"], [{ fullscreen: true }, "fullscreen"], [{ screenShare: true }, "screen-share"], [{ locked: true }, "locked"],
    ];
    for (const [c, code] of cases) {
      const d = decide(item(), ctx(c), RULES);
      expect(d.verdict, code).toBe("hold");
      expect(codes(d), code).toContain(code);
      expect(d.surface).toBeUndefined();
    }
  });
  it("mức 4 vượt mọi ngữ cảnh; VIP vượt DND/họp/toàn màn hình nhưng không vượt khóa máy/chia sẻ màn hình", () => {
    expect(decide(item({ kind: "missed-call" }), ctx({ dnd: true, locked: true, screenShare: true }), RULES).verdict).toBe("show");
    const vip = { ...RULES, vipNames: ["Văn An"] };
    expect(decide(item(), ctx({ dnd: true, dndOwners: ["calendar"], fullscreen: true }), vip).verdict).toBe("show");
    expect(decide(item(), ctx({ locked: true }), vip).verdict).toBe("hold");
    expect(decide(item(), ctx({ screenShare: true }), vip).verdict).toBe("hold");
  });
  it("tin inbox-only trong DND vẫn inbox-only (không vào tóm tắt)", () => {
    expect(decide(item({ kind: "email" }), ctx({ dnd: true }), RULES).verdict).toBe("inbox-only");
  });
  it("mute cuộc trò chuyện/nguồn/tài khoản/app/nguồn logic ⇒ silent; mute hết hạn thì thôi", () => {
    const scopes: Array<[DecideContext["mutes"], ReasonCode]> = [
      [[{ scope: "conversation", target: "c1" }], "muted-conversation"], [[{ scope: "source", target: "windows-toast" }], "muted-source"],
      [[{ scope: "account", target: "acc_1" }], "muted-account"], [[{ scope: "app", target: "zalo.app" }], "muted-app"],
      [[{ scope: "logical_source", target: "zalo" }], "muted-source"],
    ];
    for (const [mutes, code] of scopes) {
      const d = decide(item({ accountId: "acc_1" }), ctx({ mutes }), RULES);
      expect(d.verdict, code).toBe("silent");
      expect(codes(d)).toContain(code);
    }
    expect(decide(item(), ctx({ mutes: [{ scope: "conversation", target: "c1", until: NOW - 1 }] }), RULES).verdict).toBe("show");
    expect(decide(item(), ctx({ mutes: [{ scope: "conversation", target: "c1", until: NOW + 1 }] }), RULES).verdict).toBe("silent");
  });
  it("đã hoãn ⇒ inbox-only 'snoozed'; đã đọc ở nguồn ⇒ inbox-only", () => {
    const s = decide(item({ snoozedUntil: NOW + 60_000 }), ctx(), RULES);
    expect(s.verdict).toBe("inbox-only"); expect(codes(s)).toContain("snoozed");
    expect(decide(item({ alreadyReadAtSource: true }), ctx(), RULES).verdict).toBe("inbox-only");
  });
});

describe("luật: user > builtin > learned", () => {
  const rule = (p: Partial<InboxRule>): InboxRule => ({ id: "r", origin: "user", enabled: true, position: 0, cond: { logicalSource: ["zalo"] }, action: {}, ...p });
  it("verdict theo nguồn gốc ưu tiên, kèm ruleId", () => {
    const u = rule({ id: "u1", origin: "user", action: { verdict: "show" } });
    const b = rule({ id: "b1", origin: "builtin", action: { verdict: "silent" } });
    const l = rule({ id: "l1", origin: "learned", action: { verdict: "show" } });
    const d1 = decide(item({ kind: "email" }), ctx(), { ...RULES, rules: [l, b, u] });
    expect(d1.verdict).toBe("show");
    expect(d1.reasons.find((r) => r.code === "user-rule")?.ruleId).toBe("u1");
    const d2 = decide(item(), ctx(), { ...RULES, rules: [l, b] });
    expect(d2.verdict).toBe("silent");
    expect(d2.reasons.find((r) => r.code === "user-rule")?.ruleId).toBe("b1");
    expect(decide(item({ kind: "email" }), ctx(), { ...RULES, rules: [l] }).verdict).toBe("show");
  });
  it("luật user thắng mute; luật builtin/learned không thắng mute", () => {
    const mutes = [{ scope: "conversation" as const, target: "c1" }];
    expect(decide(item(), ctx({ mutes }), { ...RULES, rules: [rule({ action: { verdict: "show" } })] }).verdict).toBe("show");
    expect(decide(item(), ctx({ mutes }), { ...RULES, rules: [rule({ origin: "builtin", action: { verdict: "show" } })] }).verdict).toBe("silent");
  });
  it("priority/boost; luật tắt, luật không điều kiện không khớp; luật không khớp bị bỏ qua", () => {
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ action: { priority: 4 } })] }).priority).toBe(4);
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ origin: "learned", action: { priority: 0 } }), rule({ origin: "builtin", action: { priority: 3 } })] }).priority).toBe(3);
    const base = decide(item(), ctx(), RULES).score;
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ action: { boost: 30 } })] }).score).toBe(base + 30);
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ enabled: false, action: { verdict: "silent" } })] }).verdict).toBe("show");
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ cond: {}, action: { verdict: "silent" } })] }).verdict).toBe("show");
    expect(decide(item(), ctx(), { ...RULES, rules: [rule({ cond: { logicalSource: ["telegram"] }, action: { verdict: "silent" } })] }).verdict).toBe("show");
    expect(decide(item({ preview: "hóa đơn tháng 12" }), ctx(), { ...RULES, rules: [rule({ cond: { textAny: ["hoa don"] }, action: { verdict: "silent" } })] }).verdict).toBe("silent");
  });
});

describe("chống bão (P11)", () => {
  function run(n: number, convOf: (i: number) => string, spanMs = 60_000) {
    const win = new ShowWindow();
    const out: Decision[] = [];
    for (let i = 0; i < n; i++) {
      const at = NOW + Math.floor((i * spanMs) / n);
      const it = item({ id: `m${i}`, conversationId: convOf(i), receivedAt: at });
      const d = decide(it, ctx({ at, storm: win.counts(it.sourceId, it.conversationId, at) }), RULES);
      if (d.verdict === "show") win.record(it.sourceId, it.conversationId, at);
      out.push(d);
    }
    return out;
  }
  it("500 tin/phút một cuộc trò chuyện ⇒ show ≤ trần, đủ 500 quyết định, phần còn lại gom", () => {
    const ds = run(500, () => "c1");
    expect(ds).toHaveLength(500);
    const shown = ds.filter((d) => d.verdict === "show").length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(DEFAULT_CAPS.perConversationPerMin);
    for (const d of ds.filter((x) => x.verdict !== "show")) {
      expect(d.verdict).toBe("inbox-only");
      expect(codes(d)).toEqual(expect.arrayContaining(["grouped", "conversation-cooldown"]));
    }
  });
  it("500 tin/phút rải 100 cuộc trò chuyện một nguồn ⇒ show ≤ trần nguồn, lý do storm-throttle", () => {
    const ds = run(500, (i) => `c${i % 100}`);
    expect(ds.filter((d) => d.verdict === "show").length).toBeLessThanOrEqual(DEFAULT_CAPS.perSourcePerMin);
    expect(ds.some((d) => codes(d).includes("storm-throttle"))).toBe(true);
  });
  it("cửa sổ 1 phút trượt: sau 60 s lại được hiện", () => {
    const win = new ShowWindow();
    for (let i = 0; i < 10; i++) win.record("s", "c", NOW);
    expect(win.counts("s", "c", NOW + 59_999)).toEqual({ conversationCount1m: 10, sourceCount1m: 10 });
    expect(win.counts("s", "c", NOW + 60_000)).toEqual({ conversationCount1m: 0, sourceCount1m: 0 });
    expect(win.counts("s", undefined, NOW)).toEqual({ conversationCount1m: 0, sourceCount1m: 10 });
  });
});

describe("giải thích và tính xác định (P9)", () => {
  const KINDS: InboxKind[] = ["message", "mention", "email", "invite", "reminder", "agent", "system", "missed-call"];
  const OWNERS = [[], ["user"], ["calendar"], ["pomodoro"], ["calls", "user"]];
  function randomCase(r: () => number) {
    const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]!;
    const it = item({
      id: `i${Math.floor(r() * 1e9)}`, kind: pick(KINDS), logicalSource: pick(["zalo", "gmail", "teams", "calendar", "agent"]),
      conversationId: r() < 0.8 ? pick(["c1", "c2", "c3"]) : undefined, senderName: pick(["Nguyễn Văn An", "Bình", "Bot"]),
      preview: pick(["Gấp: duyệt PR", "flash sale 50%", "ok", "SECRET-MARKER-xyz họp nhé", ""]), sensitivity: r() < 0.15 ? "otp" : "none",
      mentionsMe: r() < 0.2, isCall: r() < 0.05, hintPriority: r() < 0.3 ? (Math.floor(r() * 5) as 0 | 1 | 2 | 3 | 4) : undefined,
      snoozedUntil: r() < 0.05 ? NOW + 1000 : undefined, alreadyReadAtSource: r() < 0.05, accountId: r() < 0.5 ? "acc_1" : undefined,
    });
    const dnd = r() < 0.3;
    const c = ctx({
      dnd, dndOwners: dnd ? pick(OWNERS) : [], locked: r() < 0.1, screenShare: r() < 0.1, fullscreen: r() < 0.1, quietProfile: r() < 0.1,
      recentFromSender2m: Math.floor(r() * 3), engagement: r() < 0.3 ? r() : undefined, sourceStatus: r() < 0.1 ? "degraded" : "ok",
      storm: { conversationCount1m: Math.floor(r() * 6), sourceCount1m: Math.floor(r() * 10) },
      mutes: r() < 0.15 ? [{ scope: pick(["conversation", "source", "app", "account", "logical_source"] as const), target: pick(["c1", "windows-toast", "zalo.app", "acc_1", "zalo"]), ...(r() < 0.5 ? { until: NOW + (r() < 0.5 ? -1 : 1) } : {}) }] : undefined,
    });
    const rules: DecideRules = {
      vipNames: r() < 0.3 ? ["Bình"] : [], keywords: r() < 0.3 ? ["gấp"] : [], noisyAumids: r() < 0.2 ? ["zalo.app"] : [],
      rules: Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({
        id: `r${i}`, origin: pick(["user", "builtin", "learned"] as const), enabled: r() < 0.9, position: Math.floor(r() * 5),
        cond: { logicalSource: [pick(["zalo", "gmail"])] }, action: pick([{ verdict: "silent" as const }, { verdict: "show" as const }, { boost: 20 }, { priority: 1 as const }]),
      })),
    };
    return { it, c, rules };
  }
  it("mọi quyết định có ≥1 lý do hợp lệ; chạy lại từ ctx đã lưu (JSON) cho cùng kết quả; explain không chứa nội dung", () => {
    const valid = new Set<string>(REASON_CODES);
    for (let seed = 1; seed <= 400; seed++) {
      const r = mulberry32(seed);
      const { it: x, c, rules } = randomCase(r);
      const d1 = decide(x, c, rules, 1);
      const msg = `seed=${seed}`;
      expect(["show", "hold", "inbox-only", "silent"], msg).toContain(d1.verdict);
      expect(d1.reasons.length, msg).toBeGreaterThan(0);
      for (const rr of d1.reasons) expect(valid.has(rr.code), `${msg} ${rr.code}`).toBe(true);
      expect(d1.priority >= 0 && d1.priority <= 4, msg).toBe(true);
      const stored = JSON.parse(JSON.stringify(d1)) as Decision;
      expect(decide(x, stored.ctx as DecideContext, rules, 1), msg).toEqual(stored);
      // chuỗi quyết định: lần 2 sau khi hết ngữ cảnh
      const d2 = decide(x, { ...(stored.ctx as DecideContext), at: NOW + 1000, dnd: false, locked: false }, rules, 2);
      const ex = explain(x.id, [d2, d1]);
      expect(ex.steps.map((s) => s.verdict), msg).toEqual([d1.verdict, d2.verdict]);
      expect(ex.verdict).toBe(d2.verdict);
      expect(ex.reasons).toEqual(d2.reasons);
      const dump = JSON.stringify(ex);
      for (const secret of ["SECRET-MARKER", "Nguyễn", "Bình", "flash sale", "duyệt PR"]) expect(dump, `${msg} ${secret}`).not.toContain(secret);
    }
  });
  it("explain khi chưa có quyết định ⇒ pending, không có bước", () => {
    expect(explain("x", [])).toEqual({ id: "x", verdict: "pending", priority: 0, score: 0, reasons: [], steps: [] });
  });
  it("REASON_CODES đủ và không trùng", () => {
    expect(new Set(REASON_CODES).size).toBe(REASON_CODES.length);
    expect(REASON_CODES).toContain("default-show");
  });
  it("toDecideItem từ NormalizedItem", () => {
    const n = normalize({ sourceId: "windows-toast", channel: "windows-toast", routeHint: "Zalo.App", kind: "message", receivedAt: NOW, senderName: "An", title: "An", body: "hello" }, { now: NOW });
    if (!n.ok) throw new Error();
    const d = toDecideItem(n.item, { accountId: "acc_1" });
    expect(d).toMatchObject({ id: n.item.id, logicalSource: "zalo", aumid: "Zalo.App", senderName: "An", preview: "hello", accountId: "acc_1", conversationId: n.item.conversation!.id, senderKey: n.item.sender!.key });
    expect(decide(d, ctx(), RULES).verdict).toBe("show");
  });
});
