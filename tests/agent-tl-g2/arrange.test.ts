import { describe, expect, it } from "vitest";
import { arrange, flatIds, foldText, holdSections, matchesQuery, oldDone, stepId, unseenDone, type ItemMeta } from "../../src/renderer/agents/board/arrange";
import { board, item, T0 } from "./helpers";

const base = { filter: "all" as const, query: "", sort: "status" as const, pinned: new Set<string>(), lang: "vi" as const };

describe("G2-1 tìm kiếm không dấu", () => {
  it("foldText bỏ dấu, đ→d, hạ chữ", () => {
    expect(foldText("Đang chạy Nhánh_Lỗi")).toBe("dang chay nhanh_loi");
  });
  it("khớp tên phiên, dự án, việc, nơi chạy; không dấu vẫn khớp có dấu", () => {
    const it = item({ name: "Sửa lỗi đăng nhập", project: "Cổng_Thanh_Toán", task: "Viết kiểm thử cho API", identity: { agent: "claude", product: "Claude Code", place: "vscode", background: false } });
    expect(matchesQuery(it, "sua loi dang nhap", "vi")).toBe(true);
    expect(matchesQuery(it, "cong thanh toan", "vi")).toBe(true);
    expect(matchesQuery(it, "kiem thu", "vi")).toBe(true);
    expect(matchesQuery(it, "vs code", "vi")).toBe(true);
    expect(matchesQuery(it, "postgres", "vi")).toBe(false);
  });
  it("mọi từ đều phải có (AND), không cần đúng thứ tự; truy vấn rỗng/khoảng trắng = khớp hết", () => {
    const it = item({ name: "alpha", task: "refactor beta" });
    expect(matchesQuery(it, "beta alpha", "vi")).toBe(true);
    expect(matchesQuery(it, "alpha gamma", "vi")).toBe(false);
    expect(matchesQuery(it, "   ", "vi")).toBe(true);
  });
  it("dùng dự án thật từ meta và nhánh git khi mục không mang", () => {
    const it = item({ name: "Agent_Island #2" });
    const meta: ItemMeta = { project: "Agent_Island", branch: "feat/g2-quan-ly" };
    expect(matchesQuery(it, "feat g2", "vi", meta)).toBe(true); // tách từ: "feat" và "g2" đều có trong nhánh
    expect(matchesQuery(it, "feat/g2-quan-ly", "vi", meta)).toBe(true);
    expect(matchesQuery(it, "agent_island", "vi", meta)).toBe(true);
  });
  it("kết hợp với bộ lọc trạng thái: lọc trước, tìm sau", () => {
    const b = board([item({ sessionId: "a", name: "web", status: "needs" }), item({ sessionId: "b", name: "web api", status: "running" }), item({ sessionId: "c", name: "cli", status: "needs" })]);
    const r = arrange(b, { ...base, filter: "needs", query: "web" });
    expect(flatIds(r.sections)).toEqual(["a"]);
    expect(r.shown).toBe(1);
    expect(r.total).toBe(2);
  });
  it("không khớp gì → không có mục nào", () => {
    const r = arrange(board([item({ name: "x" })]), { ...base, query: "zzz" });
    expect(r.sections).toEqual([]);
    expect(r.shown).toBe(0);
  });
});

describe("G2-2 sắp xếp / nhóm", () => {
  const items = [
    item({ sessionId: "n1", name: "A", project: "web", status: "needs", need: "permission" }),
    item({ sessionId: "r1", name: "B", project: "api", status: "running" }),
    item({ sessionId: "d1", name: "C", project: "web", status: "done" }),
    item({ sessionId: "r2", name: "D", project: "api", status: "running" }),
    item({ sessionId: "n2", name: "E", project: "docs", status: "needs", need: "reply" }),
  ];
  const b = board(items);
  const meta = (id: string): ItemMeta | undefined => ({ project: items.find((i) => i.sessionId === id)?.project, lastEventAt: T0 + ({ n1: 1, r1: 5, d1: 3, r2: 2, n2: 4 } as Record<string, number>)[id]! });

  it("theo trạng thái (mặc định): bốn mục theo thứ tự lõi, ghim lên đầu mục của nó", () => {
    const r = arrange(b, { ...base, pinned: new Set(["r2"]) });
    expect(r.sections.map((s) => s.key)).toEqual(["needs", "running", "done"]);
    expect(r.sections[1]!.items.map((i) => i.sessionId)).toEqual(["r2", "r1"]);
  });
  it("theo dự án: nhóm có tiêu đề + đếm Cần bạn; nhóm có Cần bạn lên trước", () => {
    const r = arrange(b, { ...base, sort: "project", meta });
    expect(r.sections.map((s) => [s.project, s.needs, s.items.length])).toEqual([["web", 1, 2], ["docs", 1, 1], ["api", 0, 2]]);
    expect(r.sections.every((s) => s.kind === "project")).toBe(true);
  });
  it("theo dự án: phiên không rõ dự án vào nhóm null, đứng cuối", () => {
    const r = arrange(board([item({ sessionId: "x", name: "x", status: "idle" }), item({ sessionId: "y", name: "y", project: "zeta", status: "idle" })]), { ...base, sort: "project" });
    expect(r.sections.map((s) => s.project)).toEqual(["zeta", null]);
  });
  it("theo dự án: ghim đứng đầu trong nhóm", () => {
    const r = arrange(b, { ...base, sort: "project", meta, pinned: new Set(["d1"]) });
    expect(r.sections[0]!.items.map((i) => i.sessionId)).toEqual(["d1", "n1"]);
  });
  it("gần nhất: danh sách phẳng theo lần động tĩnh cuối giảm dần; ghim vẫn đứng đầu", () => {
    expect(flatIds(arrange(b, { ...base, sort: "recent", meta }).sections)).toEqual(["r1", "n2", "d1", "r2", "n1"]);
    expect(flatIds(arrange(b, { ...base, sort: "recent", meta, pinned: new Set(["n1"]) }).sections)[0]).toBe("n1");
  });
  it("phiên đã nhắc lại sau xuống cuối mục Cần bạn nhưng vẫn còn trong mục", () => {
    const m = (id: string): ItemMeta | undefined => (id === "n1" ? { snoozedUntil: T0 + 60_000 } : undefined);
    const r = arrange(b, { ...base, meta: m, now: T0 });
    expect(r.sections[0]!.items.map((i) => i.sessionId)).toEqual(["n2", "n1"]);
    // hết hạn thì trở lại thứ tự gốc
    expect(arrange(b, { ...base, meta: m, now: T0 + 61_000 }).sections[0]!.items.map((i) => i.sessionId)).toEqual(["n1", "n2"]);
  });
  it("lọc một trạng thái: danh sách phẳng", () => {
    const r = arrange(b, { ...base, filter: "running" });
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0]!.kind).toBe("flat");
  });
});

describe("G2-3 điều hướng", () => {
  const ids = ["a", "b", "c"];
  it("stepId đi tới/lui, không vòng, về đầu/cuối", () => {
    expect(stepId(ids, "a", 1)).toBe("b");
    expect(stepId(ids, "c", 1)).toBeNull();
    expect(stepId(ids, "a", -1)).toBeNull();
    expect(stepId(ids, "b", "first")).toBe("a");
    expect(stepId(ids, "b", "last")).toBe("c");
    expect(stepId(ids, undefined, 1)).toBe("a");
    expect(stepId([], "a", 1)).toBeNull();
  });
});

describe("G2-4 chọn mục cho thao tác hàng loạt", () => {
  const now = T0 + 3 * 3_600_000;
  const b = board([
    item({ sessionId: "u1", status: "done", unseen: true, since: T0 }),
    item({ sessionId: "o1", status: "done", unseen: false, since: T0 }),
    item({ sessionId: "o2", status: "done", unseen: false, since: now - 5 * 60_000 }),
    item({ sessionId: "o3", status: "done", unseen: false, since: T0 }),
    item({ sessionId: "n1", status: "needs", since: T0 }),
    item({ sessionId: "r1", status: "running", since: T0 }),
  ]);
  it("unseenDone chỉ gồm Xong chưa xem, không bao giờ Cần bạn", () => {
    expect(unseenDone(b).map((i) => i.sessionId)).toEqual(["u1"]);
  });
  it("oldDone: Xong đã xem và cũ, bỏ ghim, bỏ Xong mới, bỏ Cần bạn/đang chạy/chưa xem", () => {
    expect(oldDone(b, now, new Set(["o3"])).map((i) => i.sessionId)).toEqual(["o1"]);
  });
});

describe("holdSections: đang trỏ vào bảng thì hàng không đổi chỗ (AG-06)", () => {
  const view = (items: ReturnType<typeof item>[]) => arrange(board(items), base).sections;
  const a = item({ sessionId: "hold-a" }), b = item({ sessionId: "hold-b" }), c = item({ sessionId: "hold-c" });
  it("không giữ: đúng dữ liệu thật", () => {
    const live = view([a, b]);
    expect(holdSections(null, live).sections).toBe(live);
  });
  it("phiên chuyển sang Cần bạn/biến mất/mới vào không xê hàng nào", () => {
    const held = view([a, b]);
    const needs = item({ sessionId: "hold-b", status: "needs" });
    const out = holdSections(held, view([needs, c]));
    expect(flatIds(out.sections)).toEqual([...flatIds(held), "hold-c"]);
    expect([...out.gone]).toEqual(["hold-a"]);
    expect(out.sections.flatMap((s) => s.items).find((i) => i.sessionId === "hold-b")?.status).toBe("needs");
  });
});
