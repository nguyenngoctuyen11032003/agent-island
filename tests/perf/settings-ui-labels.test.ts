import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmButton, Num, Progress, Row, Slider, TextIn, Toggle } from "../../src/renderer/settings-ui";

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

describe("trạng thái và nhãn của điều khiển Cài đặt", () => {
  it("thanh trượt lấy tên của hàng và đọc giá trị kèm đơn vị", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Độ nhòe ánh sáng" }, h(Slider, { v: 22, min: 0, max: 40, unit: " px", label: "blur", onCommit: noop })));
    expect(html).toMatch(/<input[^>]*aria-label="Độ nhòe ánh sáng"/);
    expect(html).toContain('aria-valuetext="22 px"');
  });
  it("công tắc bị khóa in thuộc tính disabled", () => {
    expect(renderToStaticMarkup(h(Toggle, { on: false, onChange: noop, label: "x", disabled: true }))).toMatch(/<button[^>]*disabled=""/);
    expect(renderToStaticMarkup(h(Toggle, { on: false, onChange: noop, label: "x" }))).not.toContain("disabled");
  });
  it("hàng ghi chú có lớp note", () => {
    expect(renderToStaticMarkup(h(Row, { title: "Mẹo", note: true }))).toContain('class="srow note"');
    expect(renderToStaticMarkup(h(Row, { title: "Thường" }))).not.toContain("note");
  });
  it("tiến độ được kẹp trong 0..100 và không in NaN", () => {
    expect(renderToStaticMarkup(h(Progress, { pct: 137, label: "tệp" }))).toContain('aria-valuenow="100"');
    expect(renderToStaticMarkup(h(Progress, { pct: Number.NaN, label: "tệp" }))).toContain('aria-valuenow="0"');
  });
  it("nút xác nhận hai bước ban đầu hiện nhãn thường, chưa ở trạng thái xác nhận", () => {
    const html = renderToStaticMarkup(h(ConfirmButton, { label: "Thoát", confirm: "Thoát hẳn?", onConfirm: noop }));
    expect(html).toContain(">Thoát<");
    expect(html).not.toContain("armed");
  });
});
