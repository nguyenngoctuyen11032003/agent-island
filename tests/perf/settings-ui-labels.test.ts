import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Num, Row, TextIn } from "../../src/renderer/settings-ui";

// Quét giao diện thật (Cài đặt, 12 trang) thấy 12 ô nhập không có nhãn truy cập: trình đọc màn hình chỉ đọc "ô nhập".
// Công tắc đã lấy tên từ hàng chứa nó; ô số và ô chữ phải làm tương tự.
const noop = () => undefined;

describe("ô nhập ở Cài đặt có nhãn truy cập", () => {
  it("Num lấy tên của hàng", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Hết giờ (giây)" }, h(Num, { v: 5, set: noop, min: 1, max: 60 })));
    expect(html).toMatch(/<input[^>]*aria-label="Hết giờ \(giây\)"/);
  });
  it("TextIn lấy tên của hàng", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Đường dẫn" }, h(TextIn, { v: "", onCommit: noop })));
    expect(html).toMatch(/<input[^>]*aria-label="Đường dẫn"/);
  });
  it("nhãn truyền thẳng thắng nhãn của hàng", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Hàng" }, h(Num, { v: 1, set: noop, label: "Số lần thử" })));
    expect(html).toContain('aria-label="Số lần thử"');
  });
  it("không có hàng và không có nhãn thì không in aria-label rỗng", () => {
    const html = renderToStaticMarkup(h(Num, { v: 1, set: noop }));
    expect(html).not.toContain('aria-label=""');
  });
});
