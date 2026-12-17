import { describe, expect, it } from "vitest";
import { createClipStore, foldText, MAX_PINNED } from "../../src/core/clip-store";

const mk = (over: Partial<{ maxItems: number; ttlMs: number }> = {}) => {
  let t = 1_000_000;
  const store = createClipStore({ now: () => t, maxItems: 3, ttlMs: 60_000, ...over });
  return { store, tick: (ms: number) => { t += ms; }, at: () => t };
};

describe("kho lịch sử clipboard", () => {
  it("thêm: mới lên đầu, id tăng dần", () => {
    const { store, tick } = mk();
    store.add("a"); tick(10); store.add("b");
    expect(store.list().map((i) => i.text)).toEqual(["b", "a"]);
    expect(store.list().map((i) => i.id)).toEqual([2, 1]);
  });
  it("trùng → đưa lên đầu, giữ id và ghim, cập nhật ts", () => {
    const { store, tick } = mk();
    store.add("a"); store.add("b"); store.pin(1, true); tick(5000);
    const r = store.add("a");
    expect(r.created).toBe(false);
    expect(r.item.id).toBe(1);
    expect(store.list().map((i) => i.text)).toEqual(["a", "b"]);
    expect(store.get(1)?.pinned).toBe(true);
    expect(store.get(1)?.ts).toBe(1_005_000);
    expect(store.size).toBe(2);
  });
  it("giới hạn maxItems chỉ tính mục chưa ghim; cũ nhất bị đẩy ra", () => {
    const { store } = mk();
    store.add("a"); store.pin(1, true);
    for (const t of ["b", "c", "d", "e"]) store.add(t);
    expect(store.list().map((i) => i.text)).toEqual(["a", "e", "d", "c"]);
  });
  it("hết hạn theo ttl, mục ghim thì không", () => {
    const { store, tick } = mk();
    store.add("a"); store.add("b"); store.pin(1, true);
    tick(59_999);
    expect(store.expire()).toBe(false);
    tick(1);
    expect(store.expire()).toBe(true);
    expect(store.list().map((i) => i.text)).toEqual(["a"]);
    tick(10 * 60_000);
    expect(store.expire()).toBe(false);
    expect(store.size).toBe(1);
  });
  it("nextExpiry: bỏ qua mục ghim", () => {
    const { store, tick, at } = mk();
    expect(store.nextExpiry()).toBeUndefined();
    store.add("a"); store.pin(1, true);
    expect(store.nextExpiry()).toBeUndefined();
    tick(1000); store.add("b");
    expect(store.nextExpiry()).toBe(at() + 60_000);
  });
  it("ghim/bỏ ghim; bỏ ghim có thể đẩy mục dư ra", () => {
    const { store } = mk({ maxItems: 1 });
    store.add("a"); store.pin(1, true); store.add("b");
    expect(store.list().map((i) => i.text)).toEqual(["a", "b"]);
    store.add("c");
    expect(store.list().map((i) => i.text)).toEqual(["a", "c"]);
    store.pin(1, false);
    expect(store.list().map((i) => i.text)).toEqual(["c"]);
    expect(store.pin(999, true)).toBe(false);
  });
  it(`ghim tối đa ${MAX_PINNED}`, () => {
    const { store } = mk({ maxItems: 200 });
    for (let i = 0; i < MAX_PINNED + 1; i++) store.add("x" + i);
    let ok = 0;
    for (const it of store.list()) if (store.pin(it.id, true)) ok++;
    expect(ok).toBe(MAX_PINNED);
  });
  it("xóa từng mục và xóa hết", () => {
    const { store } = mk();
    store.add("a"); store.add("b"); store.pin(1, true);
    expect(store.remove(2)).toBe(true);
    expect(store.remove(2)).toBe(false);
    expect(store.clear()).toBe(true);
    expect(store.clear()).toBe(false);
    expect(store.size).toBe(0);
  });
  it("tìm kiếm: bỏ dấu, không phân biệt hoa thường, mọi từ phải khớp, cả tên ứng dụng", () => {
    const { store } = mk({ maxItems: 10 });
    store.add("Nguyễn Đức Anh gửi báo cáo", "Outlook.exe"); store.add("hello world"); store.add("Đường dẫn: C:\\Tài liệu");
    expect(store.search("nguyen duc").map((i) => i.text)).toEqual(["Nguyễn Đức Anh gửi báo cáo"]);
    expect(store.search("ĐỨC báo").length).toBe(1);
    expect(store.search("HELLO").length).toBe(1);
    expect(store.search("tai lieu").length).toBe(1);
    expect(store.search("outlook").length).toBe(1);
    expect(store.search("hello xyz")).toEqual([]);
    expect(store.search("   ").length).toBe(3);
  });
  it("foldText", () => expect(foldText("Đặng Thị Ánh")).toBe("dang thi anh"));
  it("list/get trả bản sao: sửa bên ngoài không đổi kho", () => {
    const { store } = mk();
    store.add("a");
    store.list()[0]!.text = "hack"; store.get(1)!.pinned = true;
    expect(store.get(1)).toMatchObject({ text: "a", pinned: false });
  });
  it("setLimits co lại → đẩy mục dư và mục hết hạn", () => {
    const { store, tick } = mk({ maxItems: 5 });
    for (const t of ["a", "b", "c", "d"]) store.add(t);
    expect(store.setLimits({ maxItems: 2, ttlMs: 60_000 })).toBe(true);
    expect(store.list().map((i) => i.text)).toEqual(["d", "c"]);
    tick(10_000);
    expect(store.setLimits({ maxItems: 2, ttlMs: 5_000 })).toBe(true);
    expect(store.size).toBe(0);
  });
  it("restore: sắp theo ts, cấp lại id, áp giới hạn", () => {
    const { store } = mk();
    store.restore([{ id: 7, text: "old", ts: 1, pinned: false }, { id: 9, text: "new", ts: 999_999, pinned: true }, { id: 3, text: "mid", ts: 999_000, pinned: false }]);
    expect(store.list().map((i) => i.text)).toEqual(["new", "mid"]); // "old" hết hạn
    expect(store.add("z").item.id).toBe(10);
  });
});
