// Điều hướng bàn phím thuần, máy trạng thái IME của SearchField, và cấu hình chuyển động.
import { describe, expect, it } from "vitest";
import { keyToNav, moveIndex, typeahead } from "../../src/renderer/design/nav";
import { SEARCH_IDLE, searchStep } from "../../src/renderer/design/search";
import { crossFade, crossFadeFor, crossFadeReduced, transitionFor } from "../../src/renderer/design/motion";
import { CROSSFADE, DUR, REDUCED, SPRING } from "../../src/renderer/design/tokens";

describe("moveIndex", () => {
  const none = [false, false, false, false];
  it("tiến/lùi quay vòng", () => {
    expect(moveIndex(none, 3, "next")).toBe(0);
    expect(moveIndex(none, 0, "prev")).toBe(3);
    expect(moveIndex(none, 1, "next")).toBe(2);
  });
  it("bỏ qua mục vô hiệu", () => {
    const d = [false, true, true, false];
    expect(moveIndex(d, 0, "next")).toBe(3);
    expect(moveIndex(d, 3, "prev")).toBe(0);
    expect(moveIndex(d, 0, "last")).toBe(3);
    expect(moveIndex([true, false, true, false], 0, "first")).toBe(1);
  });
  it("không quay vòng khi wrap=false", () => {
    expect(moveIndex(none, 3, "next", false)).toBe(3);
    expect(moveIndex(none, 0, "prev", false)).toBe(0);
  });
  it("chưa chọn (-1): next → đầu, prev → cuối", () => {
    expect(moveIndex(none, -1, "next")).toBe(0);
    expect(moveIndex(none, -1, "prev")).toBe(3);
  });
  it("tất cả vô hiệu hoặc rỗng → -1", () => {
    expect(moveIndex([true, true], 0, "next")).toBe(-1);
    expect(moveIndex([], -1, "next")).toBe(-1);
    expect(moveIndex([true], 0, "first")).toBe(-1);
  });
});

describe("keyToNav", () => {
  it("ánh xạ phím theo hướng", () => {
    expect(keyToNav("ArrowRight")).toBe("next");
    expect(keyToNav("ArrowUp")).toBe("prev");
    expect(keyToNav("Home")).toBe("first");
    expect(keyToNav("End")).toBe("last");
    expect(keyToNav("ArrowLeft", "vertical")).toBeNull();
    expect(keyToNav("ArrowDown", "horizontal")).toBeNull();
    expect(keyToNav("Enter")).toBeNull();
  });
});

describe("typeahead", () => {
  const labels = ["Đổi tên", "Sao chép", "Sắp xếp", "Xóa"];
  const none = [false, false, false, false];
  it("nhảy tới mục kế tiếp bắt đầu bằng chữ", () => {
    expect(typeahead(labels, none, 0, "x")).toBe(3);
    expect(typeahead(labels, none, 0, "s")).toBe(1);
    expect(typeahead(labels, none, 1, "s")).toBe(2);
    expect(typeahead(labels, none, 2, "s")).toBe(1);
  });
  it("gõ nhiều chữ khớp tiền tố; bỏ qua mục vô hiệu; không khớp → -1", () => {
    expect(typeahead(labels, none, 0, "sắ")).toBe(2);
    expect(typeahead(labels, [false, true, false, false], 0, "sao")).toBe(-1);
    expect(typeahead(labels, none, 0, "")).toBe(-1);
    expect(typeahead(labels, none, 0, "z")).toBe(-1);
  });
});

describe("searchStep (IME-safe)", () => {
  it("gõ thường: báo ngay", () => expect(searchStep(SEARCH_IDLE, { kind: "input", value: "a" })).toEqual({ state: SEARCH_IDLE, emit: "a" }));
  it("đang soạn thảo: KHÔNG báo; kết thúc soạn thảo: báo giá trị cuối một lần", () => {
    let s = searchStep(SEARCH_IDLE, { kind: "compositionstart" });
    expect(s.state.composing).toBe(true);
    s = searchStep(s.state, { kind: "input", value: "d" });
    expect(s.emit).toBeUndefined();
    s = searchStep(s.state, { kind: "input", value: "đ" });
    expect(s.emit).toBeUndefined();
    s = searchStep(s.state, { kind: "compositionend", value: "đèn" });
    expect(s.state.composing).toBe(false);
    expect(s.emit).toBe("đèn");
  });
  it("sự kiện input có isComposing=true cũng không báo (trình duyệt không bắn compositionstart trước)", () => {
    expect(searchStep(SEARCH_IDLE, { kind: "input", value: "d", isComposing: true }).emit).toBeUndefined();
  });
  it("xóa: báo chuỗi rỗng và thoát soạn thảo", () => {
    const s = searchStep({ composing: true }, { kind: "clear" });
    expect(s).toEqual({ state: { composing: false }, emit: "" });
  });
});

describe("motion", () => {
  it("transitionFor: lò xo theo loại; giảm chuyển động → REDUCED (fade 120 ms)", () => {
    expect(transitionFor("snappy", false)).toEqual(SPRING.snappy);
    expect(transitionFor("smooth", false)).toEqual(SPRING.smooth);
    expect(transitionFor("bubble", false)).toEqual(SPRING.bubble);
    for (const k of ["snappy", "smooth", "bubble", "fade"] as const) expect(transitionFor(k, true)).toEqual(REDUCED);
    expect(REDUCED.duration * 1000).toBe(DUR.fast);
  });
  it("transitionFor('fade') không phải lò xo", () => {
    const t = transitionFor("fade", false);
    expect("type" in t).toBe(false);
    expect((t as { duration: number }).duration).toBe(DUR.fast / 1000);
  });
  it("không trả về tham chiếu dùng chung có thể bị sửa nhầm", () => expect(transitionFor("snappy", false)).not.toBe(SPRING.snappy));
  it("crossFade: mờ nhẹ + dịch 4 px, blur nhỏ, chỉ opacity/y/filter", () => {
    expect(crossFade.initial).toEqual({ opacity: 0, y: CROSSFADE.shiftPx, filter: `blur(${CROSSFADE.blurPx}px)` });
    expect(crossFade.animate).toEqual({ opacity: 1, y: 0, filter: "blur(0px)" });
    expect(Math.abs(crossFade.exit.y ?? 0)).toBe(4);
    for (const v of [crossFade.initial, crossFade.animate, crossFade.exit]) expect(Object.keys(v).every((k) => ["opacity", "y", "filter"].includes(k))).toBe(true);
    expect(CROSSFADE.blurPx).toBeLessThanOrEqual(4);
  });
  it("crossFade giảm chuyển động: chỉ opacity", () => {
    expect(Object.keys(crossFadeReduced.initial)).toEqual(["opacity"]);
    expect(crossFadeFor(true)).toBe(crossFadeReduced);
    expect(crossFadeFor(false)).toBe(crossFade);
    expect(crossFadeReduced.transition).toEqual(REDUCED);
  });
});
