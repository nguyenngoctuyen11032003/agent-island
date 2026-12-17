import { describe, expect, it } from "vitest";
import {
  batchAllowable, batchDeniable, canAlways, clock, currentIndex, dangerCategories, DEFAULT_ALWAYS, eligibleFor, expiryState, initialUi, isBroad, isTyping, navKey, normalizeChoice,
  reduceUi, remainingMs, runBatch, showBatch, sortQueue, SOON_MS, waited, type QueuedPerm, type QueueUi, type UiAction,
} from "../../src/renderer/permq/model";
import { DANGER_CATEGORIES } from "../../src/core/agent-types";
import { categoryKey } from "../../src/renderer/permq/model";
import dict from "../../src/renderer/i18n/permq";

let seq = 0;
const p = (o: Partial<QueuedPerm> = {}): QueuedPerm => ({ id: ++seq, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 1000 + seq, ...o });
const NOW = 10_000;

describe("điều kiện duyệt hàng loạt", () => {
  it("allow: loại nguy hiểm, bị cắt, câu hỏi, kế hoạch; deny: loại câu hỏi thôi", () => {
    const q = { question: "a?", multiSelect: false, options: [{ label: "x" }] };
    const cases: Array<[string, QueuedPerm, boolean, boolean]> = [
      ["thường", p(), true, true],
      ["nguy hiểm", p({ danger: true }), false, true],
      ["bị cắt", p({ truncated: true }), false, true],
      ["kế hoạch", p({ tool: "ExitPlanMode" }), false, true],
      ["câu hỏi", p({ tool: "AskUserQuestion", questions: [q] }), false, false],
    ];
    for (const [n, x, allow, deny] of cases) { expect(batchAllowable(x), `allow ${n}`).toBe(allow); expect(batchDeniable(x), `deny ${n}`).toBe(deny); }
  });
  it("'Duyệt tất cả' chỉ hiện khi có ≥ 2 yêu cầu ĐỦ ĐIỀU KIỆN (không đếm yêu cầu nguy hiểm)", () => {
    expect(showBatch([p()], "allow")).toBe(false);
    expect(showBatch([p(), p({ danger: true })], "allow")).toBe(false);
    expect(showBatch([p(), p()], "allow")).toBe(true);
    expect(showBatch([p(), p(), p({ danger: true })], "allow")).toBe(true);
    expect(eligibleFor([p(), p(), p({ danger: true })], "allow")).toHaveLength(2);
    expect(showBatch([p({ danger: true }), p({ danger: true })], "deny")).toBe(true); // từ chối được cả nguy hiểm
  });
  it("sortQueue: cũ nhất trước, ổn định theo id", () => {
    const a = p({ createdAt: 5 }), b = p({ createdAt: 1 }), c = p({ createdAt: 5 });
    expect(sortQueue([a, b, c]).map((x) => x.id)).toEqual([b.id, a.id, c.id]);
  });
});

describe("đếm ngược", () => {
  it("remainingMs/expiryState/clock", () => {
    expect(remainingMs(p(), NOW)).toBeUndefined();
    expect(expiryState(p(), NOW)).toBe("unknown");
    expect(expiryState(p({ expiresAt: NOW + SOON_MS + 1 }), NOW)).toBe("ok");
    expect(expiryState(p({ expiresAt: NOW + SOON_MS - 1 }), NOW)).toBe("soon");
    expect(expiryState(p({ expiresAt: NOW }), NOW)).toBe("expired");
    expect(expiryState(p({ expiresAt: NOW - 5 }), NOW)).toBe("expired");
    expect(remainingMs(p({ expiresAt: NOW - 5 }), NOW)).toBe(0);
    expect([clock(0), clock(-9), clock(1), clock(61_000), clock(590_000), clock(3_600_000)]).toEqual(["0:00", "0:00", "0:01", "1:01", "9:50", "1:00:00"]);
    expect(waited(p({ createdAt: 4_000 }), NOW)).toBe("0:06");
  });
});

describe("nhóm nguy hiểm", () => {
  it("mọi DangerCategory của hợp đồng có nhãn i18n vi + en", () => {
    for (const c of DANGER_CATEGORIES) {
      const k = categoryKey(c);
      expect(k, c).toBeDefined();
      expect((dict.vi as Record<string, string>)[k!], `vi ${c}`).toBeTruthy();
      expect((dict.en as Record<string, string>)[k!], `en ${c}`).toBeTruthy();
    }
  });
  it("dangerCategories bỏ nhóm lạ và trùng; không dangerInfo → rỗng", () => {
    expect(dangerCategories(p({ danger: true }))).toEqual([]);
    expect(dangerCategories(p({ danger: true, dangerInfo: { dangerous: true, categories: ["mass-delete", "mass-delete", "alien" as never, "obfuscated"] } }))).toEqual(["mass-delete", "obfuscated"]);
  });
});

describe("Luôn cho phép", () => {
  it("chỉ khi agent đề xuất, không nguy hiểm, đọc đủ, không câu hỏi", () => {
    expect(canAlways(p({ always: true }))).toBe(true);
    expect(canAlways(p())).toBe(false);
    expect(canAlways(p({ always: true, danger: true }))).toBe(false);
    expect(canAlways(p({ always: true, truncated: true }))).toBe(false);
  });
  it("mặc định hẹp; chuẩn hóa giá trị lạ; phạm vi rộng/vĩnh viễn có cảnh báo", () => {
    expect(DEFAULT_ALWAYS).toEqual({ scope: "command", expiry: "1h" });
    expect(normalizeChoice(undefined)).toEqual(DEFAULT_ALWAYS);
    expect(normalizeChoice({ scope: "tool-dir", expiry: "1d" })).toEqual({ scope: "tool-dir", expiry: "1d" });
    expect(normalizeChoice({ scope: "all" as never, expiry: "never" as never })).toEqual(DEFAULT_ALWAYS);
    expect(isBroad({ scope: "command", expiry: "1h" })).toBe(false);
    expect(isBroad({ scope: "tool-project", expiry: "1h" })).toBe(true);
    expect(isBroad({ scope: "command", expiry: "forever" })).toBe(true);
  });
});

describe("phím", () => {
  it("mũi tên/Home/End/PageUp/PageDown; phím khác bỏ qua; ô nhập không bị nuốt phím", () => {
    expect(["ArrowLeft", "ArrowUp", "PageUp"].map(navKey)).toEqual(["prev", "prev", "prev"]);
    expect(["ArrowRight", "ArrowDown", "PageDown"].map(navKey)).toEqual(["next", "next", "next"]);
    expect([navKey("Home"), navKey("End"), navKey("a"), navKey("Enter")]).toEqual(["first", "last", null, null]);
    expect([isTyping("INPUT"), isTyping("textarea"), isTyping("SELECT"), isTyping("BUTTON"), isTyping(undefined)]).toEqual([true, true, true, false, false]);
  });
});

describe("reducer giao diện hàng đợi", () => {
  const a = p({ createdAt: 1 }), b = p({ createdAt: 2 }), c = p({ createdAt: 3 });
  const q = [a, b, c];
  const run = (ui: QueueUi, ...acts: UiAction[]) => acts.reduce(reduceUi, ui);

  it("mặc định xem yêu cầu CŨ NHẤT (không bị chôn dưới yêu cầu mới)", () => {
    expect(currentIndex(q, initialUi)).toBe(0);
    expect(currentIndex([a, b, c, p({ createdAt: 9 })], initialUi)).toBe(0);
  });
  it("điều hướng trước/sau/đầu/cuối, kẹp ở hai đầu", () => {
    let ui = run(initialUi, { type: "nav", to: "prev", perms: q });
    expect(currentIndex(q, ui)).toBe(0);
    ui = run(ui, { type: "nav", to: "next", perms: q });
    expect(currentIndex(q, ui)).toBe(1);
    ui = run(ui, { type: "nav", to: "last", perms: q }, { type: "nav", to: "next", perms: q });
    expect(currentIndex(q, ui)).toBe(2);
    ui = run(ui, { type: "nav", to: "first", perms: q });
    expect(currentIndex(q, ui)).toBe(0);
    expect(reduceUi(initialUi, { type: "nav", to: "next", perms: [] })).toBe(initialUi);
  });
  it("thẻ đang xem biến mất (đã trả lời ở nơi khác) → về yêu cầu cũ nhất", () => {
    const ui = run(initialUi, { type: "select", id: c.id });
    expect(run(ui, { type: "sync", perms: [a, b] }).selectedId).toBeNull();
    expect(currentIndex([a, b], run(ui, { type: "sync", perms: [a, b] }))).toBe(0);
    expect(run(ui, { type: "sync", perms: q })).toBe(ui);
  });
  it("hộp xác nhận chỉ mở khi ≥ 2 yêu cầu đủ điều kiện, danh sách ĐÓNG BĂNG lúc mở", () => {
    const d = p({ danger: true, createdAt: 4 });
    expect(reduceUi(initialUi, { type: "openDialog", mode: "allow", perms: [a, d] })).toBe(initialUi);
    const ui = run(initialUi, { type: "openDialog", mode: "allow", perms: [a, b, d] });
    expect(ui.dialog).toEqual({ mode: "allow", ids: [a.id, b.id] });
    // yêu cầu mới đến sau khi mở không lọt vào danh sách đã xác nhận
    expect(run(ui, { type: "sync", perms: [a, b, d, p()] }).dialog!.ids).toEqual([a.id, b.id]);
  });
  it("hộp xác nhận tự đóng khi còn dưới 2 yêu cầu (đã trả lời ở nơi khác)", () => {
    const ui = run(initialUi, { type: "openDialog", mode: "allow", perms: q });
    expect(run(ui, { type: "sync", perms: [a, b] }).dialog!.ids).toEqual([a.id, b.id]);
    expect(run(ui, { type: "sync", perms: [a] }).dialog).toBeNull();
  });
  it("đang xử lý thì không đóng hộp được; xong thì đóng và hiện kết quả", () => {
    let ui = run(initialUi, { type: "openDialog", mode: "allow", perms: q }, { type: "batchStart" });
    expect(run(ui, { type: "closeDialog" }).dialog).not.toBeNull();
    ui = run(ui, { type: "batchDone", result: { done: [1, 2], skipped: [3] } });
    expect(ui).toMatchObject({ busy: false, dialog: null, notice: { kind: "batch", done: 2, skipped: 1 } });
    expect(run(ui, { type: "nav", to: "next", perms: q }).notice).toBeNull();
  });
});

describe("runBatch (tương tác với dịch vụ giả)", () => {
  const a = p(), b = p();
  const open = () => reduceUi(initialUi, { type: "openDialog", mode: "allow", perms: [a, b] });
  const harness = (fn: Parameters<typeof runBatch>[1]) => {
    let ui = open(); const calls: UiAction[] = [];
    const dispatch = (x: UiAction) => { calls.push(x); ui = reduceUi(ui, x); };
    return { calls, get ui() { return ui; }, go: () => runBatch(ui, fn, dispatch), dispatch };
  };

  it("gửi đúng ids đã đóng băng + quyết định, rồi hiện kết quả", async () => {
    const seen: unknown[] = [];
    const h = harness((ids, d) => { seen.push([ids, d]); return { done: [ids[0]!], skipped: [ids[1]!] }; });
    await h.go();
    expect(seen).toEqual([[[a.id, b.id], "allow"]]);
    expect(h.ui).toMatchObject({ busy: false, dialog: null, notice: { kind: "batch", done: 1, skipped: 1 } });
  });
  it("dịch vụ ném lỗi/trả rác → thông báo lỗi, không ném ra ngoài, không kẹt busy", async () => {
    for (const fn of [() => { throw new Error("x"); }, () => Promise.reject(new Error("y")), () => ({ nope: 1 }) as never]) {
      const h = harness(fn);
      await expect(h.go()).resolves.toBeUndefined();
      expect(h.ui).toMatchObject({ busy: false, dialog: null, notice: { kind: "batchFail" } });
    }
  });
  it("bấm xác nhận hai lần: chỉ gọi dịch vụ một lần", async () => {
    let n = 0; let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const h = harness(async (ids) => { n++; await gate; return { done: ids, skipped: [] }; });
    const first = h.go();
    await h.go(); // ui.busy đã true → bỏ qua
    release(); await first;
    expect(n).toBe(1);
  });
  it("không có hộp xác nhận → không gọi gì (không thể duyệt một chạm)", async () => {
    let n = 0;
    await runBatch(initialUi, () => { n++; return { done: [], skipped: [] }; }, () => {});
    expect(n).toBe(0);
  });
});
