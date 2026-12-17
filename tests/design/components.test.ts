// Dựng tĩnh bằng react-dom/server (repo không có jsdom): kiểm vai trò/aria, nhãn bắt buộc, các trạng thái trống/tải/lỗi.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Banner, Button, Card, Chip, EmptyState, ErrorState, IconButton, List, ListItem, Menu, MoreMenu, SearchField, Section, Segmented, SettingRow, Sheet, Skeleton, Slider, Toggle, Tooltip } from "../../src/renderer/design";

const html = (el: ReactElement) => renderToStaticMarkup(el);
const noop = () => {};

describe("Button", () => {
  it("mặc định: type=button, không aria-busy", () => {
    const s = html(h(Button, null, "Lưu"));
    expect(s).toContain('type="button"');
    expect(s).toContain("ai-btn-secondary");
    expect(s).not.toContain("aria-busy");
    expect(s).toContain("Lưu");
  });
  it("vô hiệu: thuộc tính disabled", () => expect(html(h(Button, { disabled: true }, "x"))).toMatch(/<button[^>]* disabled=""/));
  it("đang tải: aria-busy + aria-disabled, vẫn focus được (không disabled), có vòng quay", () => {
    const s = html(h(Button, { loading: true }, "Lưu"));
    expect(s).toContain('aria-busy="true"');
    expect(s).toContain('aria-disabled="true"');
    expect(s).not.toMatch(/ disabled=""/);
    expect(s).toContain("ai-spin");
    expect(s).toContain("is-loading");
  });
  it("lỗi: lớp is-invalid + data-invalid (không dùng aria-invalid sai vai trò)", () => {
    const s = html(h(Button, { invalid: true }, "Thử lại"));
    expect(s).toContain("is-invalid");
    expect(s).toContain('data-invalid="true"');
    expect(s).not.toContain("aria-invalid");
  });
  it("biến thể và cỡ", () => {
    expect(html(h(Button, { variant: "primary", size: "sm" }, "a"))).toContain("ai-btn-primary ai-btn-sm");
    expect(html(h(Button, { variant: "danger" }, "a"))).toContain("ai-btn-danger");
  });
});

describe("IconButton", () => {
  it("luôn có aria-label và title bằng label", () => {
    const s = html(h(IconButton, { icon: "x", label: "Đóng" }));
    expect(s).toContain('aria-label="Đóng"');
    expect(s).toContain('title="Đóng"');
    expect(s).toContain('aria-hidden="true"'); // icon trang trí
  });
  it("active → aria-pressed; không truyền → không có aria-pressed", () => {
    expect(html(h(IconButton, { icon: "pin", label: "Ghim", active: true }))).toContain('aria-pressed="true"');
    expect(html(h(IconButton, { icon: "pin", label: "Ghim" }))).not.toContain("aria-pressed");
  });
  it("đang tải: aria-busy, aria-label giữ nguyên", () => {
    const s = html(h(IconButton, { icon: "pin", label: "Ghim", loading: true }));
    expect(s).toContain('aria-busy="true"');
    expect(s).toContain('aria-label="Ghim"');
  });
  it("mọi chỗ dùng <IconButton trong design/*.tsx đều có label=", () => {
    const dir = join(__dirname, "..", "..", "src", "renderer", "design");
    for (const f of ["components.tsx", "live.tsx"]) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/<IconButton\b[^>]*?\/?>/g)) expect(m[0], `${f}: ${m[0]}`).toMatch(/\blabel=/);
    }
  });
});

describe("Toggle, Slider, Chip", () => {
  it("Toggle role=switch, aria-checked, aria-label", () => {
    const on = html(h(Toggle, { checked: true, onChange: noop, label: "Âm thanh" }));
    expect(on).toContain('role="switch"');
    expect(on).toContain('aria-checked="true"');
    expect(on).toContain('aria-label="Âm thanh"');
    expect(on).toContain("is-on");
    expect(html(h(Toggle, { checked: false, onChange: noop, label: "x", disabled: true }))).toContain('aria-checked="false"');
  });
  it("Slider: input range có aria-label, aria-valuetext từ format", () => {
    const s = html(h(Slider, { value: 150, min: 100, max: 200, onChange: noop, label: "Cỡ chữ", format: (v: number) => `${v}%` }));
    expect(s).toContain('type="range"');
    expect(s).toContain('aria-label="Cỡ chữ"');
    expect(s).toContain('aria-valuetext="150%"');
    expect(s).toContain("--ai-slider-pct:50%");
  });
  it("Chip bấm được là button có aria-pressed khi pressed", () => {
    expect(html(h(Chip, { onClick: noop, pressed: true }, "Lọc"))).toMatch(/<button[^>]*aria-pressed="true"/);
    expect(html(h(Chip, null, "Tĩnh"))).toMatch(/^<span/);
  });
});

describe("Card, List", () => {
  it("List có role=list + nhãn; ListItem có nút khi onClick và aria-current khi chọn", () => {
    const s = html(h(List, { label: "Thiết bị" }, h(ListItem, { title: "A", sub: "phụ", onClick: noop, selected: true }), h(ListItem, { title: "B" })));
    expect(s).toContain('role="list"');
    expect(s).toContain('aria-label="Thiết bị"');
    expect(s).toContain('aria-current="true"');
    expect(s.match(/<button/g)?.length).toBe(1);
  });
  it("Card theo tone", () => expect(html(h(Card, { tone: "danger" }, "x"))).toContain("ai-tone-danger"));
});

describe("Sheet", () => {
  it("đóng: không dựng gì", () => expect(html(h(Sheet, { open: false, title: "T", closeLabel: "Đóng", onClose: noop }, "x"))).toBe(""));
  it("mở: role=dialog, aria-modal, aria-labelledby trỏ tới tiêu đề, nút đóng có nhãn", () => {
    const s = html(h(Sheet, { open: true, title: "Ghép đôi", closeLabel: "Đóng", onClose: noop, footer: "chân" }, "thân"));
    expect(s).toContain('role="dialog"');
    expect(s).toContain('aria-modal="true"');
    const id = s.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(s).toContain(`id="${id}"`);
    expect(s).toContain("Ghép đôi");
    expect(s).toContain('aria-label="Đóng"');
    expect(s).toContain('tabindex="-1"');
    expect(s).toContain("chân");
  });
});

describe("Tooltip", () => {
  it("không hiện bong bóng khi chưa rê/focus", () => expect(html(h(Tooltip, { text: "Gợi ý" }, h("span", null, "a")))).not.toContain('role="tooltip"'));
});

describe("Trống / tải / lỗi", () => {
  it("trống: có câu ngắn và hành động hữu ích", () => {
    const s = html(h(EmptyState, { title: "Chưa có thông báo", hint: "Mọi thứ đã xử lý", action: { label: "Làm mới", onClick: noop } }));
    expect(s).toContain('role="status"');
    expect(s).toContain("Chưa có thông báo");
    expect(s).toContain("Làm mới");
  });
  it("tải: khung xương đúng số dòng, aria-busy, có nhãn, không spinner", () => {
    const s = html(h(Skeleton, { rows: 4, label: "Đang tải" }));
    expect(s.match(/ai-skel-row/g)?.length).toBe(4);
    expect(s).toContain('aria-busy="true"');
    expect(s).toContain('aria-label="Đang tải"');
    expect(s).not.toContain("ai-spin");
  });
  it("lỗi: role=alert, nói rõ + cách sửa + Thử lại", () => {
    const s = html(h(ErrorState, { title: "Không tải được", detail: "Mất kết nối", fix: "Kiểm tra mạng", retryLabel: "Thử lại", onRetry: noop }));
    expect(s).toContain('role="alert"');
    for (const t of ["Không tải được", "Mất kết nối", "Kiểm tra mạng", "Thử lại"]) expect(s).toContain(t);
  });
  it("lỗi không có onRetry thì không có nút", () => expect(html(h(ErrorState, { title: "x", retryLabel: "Thử lại" }))).not.toContain("<button"));
});

describe("Segmented", () => {
  const opts = [{ value: "system", label: "Hệ thống" }, { value: "dark", label: "Tối" }, { value: "light", label: "Sáng", disabled: true }] as const;
  it("radiogroup + radio, aria-checked, một điểm dừng Tab", () => {
    const s = html(h(Segmented, { options: opts, value: "dark", onChange: noop, label: "Chủ đề" }));
    expect(s).toContain('role="radiogroup"');
    expect(s).toContain('aria-label="Chủ đề"');
    expect(s.match(/role="radio"/g)?.length).toBe(3);
    expect(s).toMatch(/aria-checked="true"[^>]*>|aria-checked="true"/);
    expect(s.match(/tabindex="0"/g)?.length).toBe(1);
    expect(s.match(/tabindex="-1"/g)?.length).toBe(2);
    expect(s.match(/aria-checked="true"/g)?.length).toBe(1);
  });
  it("không có mục nào chọn: điểm dừng Tab là mục dùng được đầu tiên", () => {
    const s = html(h(Segmented, { options: opts, value: "nope" as never, onChange: noop, label: "x" }));
    expect(s.match(/tabindex="0"/g)?.length).toBe(1);
    expect(s.indexOf('tabindex="0"')).toBeLessThan(s.indexOf('tabindex="-1"'));
  });
  it("mục vô hiệu có disabled; nút chỉ icon dùng ariaLabel", () => {
    const s = html(h(Segmented, { options: [{ value: "a", label: "", icon: "pin", ariaLabel: "Ghim" }, ...opts.slice(2)], value: "a", onChange: noop, label: "g" }));
    expect(s).toContain('aria-label="Ghim"');
    expect(s).toMatch(/disabled=""/);
  });
});

describe("SearchField", () => {
  const base = { value: "", onChange: noop, label: "Tìm cài đặt", clearLabel: "Xóa tìm kiếm" };
  it("trống: có input search + aria-label, KHÔNG có nút xóa", () => {
    const s = html(h(SearchField, base));
    expect(s).toContain('type="search"');
    expect(s).toContain('aria-label="Tìm cài đặt"');
    expect(s).not.toContain("Xóa tìm kiếm");
  });
  it("có giá trị: nút xóa có aria-label lấy từ props", () => {
    const s = html(h(SearchField, { ...base, value: "đèn" }));
    expect(s).toContain('value="đèn"');
    expect(s).toContain('aria-label="Xóa tìm kiếm"');
  });
  it("vô hiệu: không có nút xóa", () => expect(html(h(SearchField, { ...base, value: "a", disabled: true }))).not.toContain("Xóa tìm kiếm"));
});

describe("SettingRow, Section", () => {
  it("SettingRow: nhãn + mô tả + điều khiển, aria-labelledby/describedby", () => {
    const s = html(h(SettingRow, { label: "Âm thanh", description: "Chỉ phát cho việc khẩn", control: h(Toggle, { checked: false, onChange: noop, label: "Âm thanh" }) }));
    const l = s.match(/aria-labelledby="([^"]+)"/)?.[1], d = s.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(l && s.includes(`id="${l}"`)).toBeTruthy();
    expect(d && s.includes(`id="${d}"`)).toBeTruthy();
    expect(s).toContain('role="switch"');
  });
  it("SettingRow: control là hàm nhận id; controlId → thẻ label for", () => {
    let got: { labelId: string; descId?: string } | undefined;
    const s = html(h(SettingRow, { label: "Cỡ chữ", controlId: "ts", control: (ids: { labelId: string; descId?: string }) => { got = ids; return h("input", { id: "ts" }); } }));
    expect(got?.labelId).toBeTruthy();
    expect(got?.descId).toBeUndefined();
    expect(s).toMatch(/<label[^>]*for="ts"/);
    expect(s).not.toContain("aria-describedby");
  });
  it("Section: tiêu đề đúng cấp và liên kết với vùng", () => {
    const s = html(h(Section, { title: "Giao diện", level: 2, description: "Mô tả" }, "nội dung"));
    expect(s).toMatch(/<section[^>]*aria-labelledby="([^"]+)"/);
    expect(s).toMatch(/<h2[^>]*>Giao diện<\/h2>/);
    expect(html(h(Section, { title: "x" }, "y"))).toContain("<h3");
  });
});

describe("Banner", () => {
  it("danger → role=alert; info/warning → role=status", () => {
    expect(html(h(Banner, { tone: "danger", title: "Lỗi" }, "x"))).toContain('role="alert"');
    expect(html(h(Banner, { tone: "warning" }, "x"))).toContain('role="status"');
    expect(html(h(Banner, null, "x"))).toContain("ai-banner-info");
  });
  it("có hành động và nút đóng có nhãn; icon trang trí", () => {
    const s = html(h(Banner, { tone: "warning", title: "Mạng công cộng", action: { label: "Mở cài đặt", onClick: noop }, dismiss: { label: "Ẩn", onClick: noop } }, "Chi tiết"));
    expect(s).toContain("Mở cài đặt");
    expect(s).toContain('aria-label="Ẩn"');
    expect(s).toContain('aria-hidden="true"');
    expect(s).toContain("Mạng công cộng");
  });
});

describe("Menu / MoreMenu", () => {
  const items = [{ id: "a", label: "Đổi tên", onSelect: noop }, { id: "b", label: "Ẩn", onSelect: noop, checked: true }, { id: "c", label: "Xóa", onSelect: noop, tone: "danger" as const, separatorBefore: true }, { id: "d", label: "Khóa", onSelect: noop, disabled: true }];
  it("đóng: chỉ có nút, aria-haspopup=menu, aria-expanded=false, aria-label", () => {
    const s = html(h(MoreMenu, { items, label: "Thêm hành động" }));
    expect(s).toContain('aria-haspopup="menu"');
    expect(s).toContain('aria-expanded="false"');
    expect(s).toContain('aria-label="Thêm hành động"');
    expect(s).not.toContain('role="menu"');
  });
  it("mở: role=menu, menuitem/menuitemcheckbox, separator, một mục tabindex=0, aria-controls khớp id", () => {
    const s = html(h(MoreMenu, { items, label: "Thêm hành động", defaultOpen: true }));
    expect(s).toContain('aria-expanded="true"');
    expect(s).toContain('role="menu"');
    expect(s.match(/role="menuitem"/g)?.length).toBe(3);
    expect(s.match(/role="menuitemcheckbox"/g)?.length).toBe(1);
    expect(s).toContain('aria-checked="true"');
    expect(s).toContain('role="separator"');
    expect(s.match(/tabindex="0"/g)?.length).toBe(1);
    const c = s.match(/aria-controls="([^"]+)"/)?.[1];
    expect(c && s.includes(`id="${c}"`)).toBeTruthy();
    expect(s).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[^])*Khóa/);
  });
  it("Menu tùy biến nút kích hoạt", () => {
    const s = html(h(Menu, { items, label: "Tùy chọn", trigger: (p) => h("button", { ...p, ref: undefined, type: "button" }, "Mở") }));
    expect(s).toContain('aria-haspopup="menu"');
    expect(s).toContain("Mở");
  });
});
