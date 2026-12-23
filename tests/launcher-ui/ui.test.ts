import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LAUNCHER_SETTINGS, LAUNCHER_GROUPS } from "../../src/core/m8-types";
import { Launcher } from "../../src/renderer/Launcher";
import { lncDict, fieldLabel, makeLt, GROUP_KEY } from "../../src/renderer/launcher/i18n";
import { DraftCard, Guide, ModeChip, ResultList } from "../../src/renderer/launcher/LauncherParts";
import { LauncherSettings } from "../../src/renderer/launcher/LauncherSettings";
import { resp, row } from "./helpers";

const t = makeLt("vi");
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const noop = () => undefined;

describe("danh sách kết quả: mẫu combobox/listbox", () => {
  const groups = resp([["apps", [row("1", "apps", "Chrome", { hint: "Mở", altHint: "Chạy với quyền admin" }), row("2", "apps", "Code")]], ["files", [row("3", "files", "báo cáo.pdf", { icon: "ext:.pdf", sub: "D:\\Tài liệu" })]]]).groups;
  const out = html(createElement(ResultList, { groups, sel: 0, t, onPick: noop, onHover: noop }));
  it("mỗi nhóm là role=group có aria-labelledby trỏ tới tiêu đề nhóm; dòng là role=option với id theo vị trí", () => {
    expect(out.match(/role="group"/g)).toHaveLength(2);
    const ids = [...out.matchAll(/aria-labelledby="([^"]+)"/g)].map((m) => m[1]!);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(out).toContain(`id="${id}"`);
    expect(out.match(/role="option"/g)).toHaveLength(3);
    for (const i of [0, 1, 2]) expect(out).toContain(`id="lnc-opt-${i}"`);
    expect(out).toContain("Ứng dụng");
    expect(out).toContain("Tệp");
  });
  it("chỉ dòng đang chọn có aria-selected=true và hiện gợi ý hint/altHint; đuôi tệp vẽ bằng chữ, không emoji", () => {
    expect(out.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(out).toContain("Chạy với quyền admin");
    expect(out).toContain(">Ctrl+Enter<");
    expect(out).toContain('class="lnc-ext">PDF<');
    expect(out.split("Chạy với quyền admin")).toHaveLength(2);
  });
  it("nhãn nhóm do main gửi được ưu tiên, thiếu thì dùng nhãn dự phòng i18n", () => {
    const g = [{ id: "units" as const, label: "Đổi đơn vị!", rows: [row("u", "units", "1 km = 0,62 mi")] }, { id: "zones" as const, label: "", rows: [row("z", "zones", "Tokyo 21:00")] }];
    const o = html(createElement(ResultList, { groups: g, sel: 1, t, onPick: noop, onHover: noop }));
    expect(o).toContain("Đổi đơn vị!");
    expect(o).toContain("Múi giờ");
  });
});

describe("màn bản nháp", () => {
  const draft = { kind: "mail" as const, fields: { to: "a@b.c", subject: "Chào", body: "" }, needsConfirm: true as const };
  const out = (over = {}) => html(createElement(DraftCard, { draft, t, ready: true, busy: false, confirmRef: createRef<HTMLButtonElement>(), onConfirm: noop, onEdit: noop, ...over }));
  it("hiện trường đã hiểu (bỏ trường rỗng), nhãn trường, ghi chú 'chưa gửi' và nút Xác nhận", () => {
    const o = out();
    expect(o).toContain("Gửi tới");
    expect(o).toContain("a@b.c");
    expect(o).toContain("Chủ đề");
    expect(o).not.toContain("Nội dung");
    expect(o).toContain("Chưa gửi");
    expect(o).toContain("Mở cửa sổ soạn thư");
    expect(o).toContain("Sửa câu gõ");
  });
  it("chưa khớp câu đang gõ (ready=false): nút Xác nhận bị khóa và có thông báo cập nhật", () => {
    const o = out({ ready: false });
    expect(o).toMatch(/<button[^>]*disabled=""[^>]*>[^]*Mở cửa sổ soạn thư/);
    expect(o).toContain("Đang cập nhật bản nháp");
  });
  it("sự kiện dùng chuỗi riêng; không đọc được trường nào thì báo rõ và khóa nút", () => {
    const o = out({ draft: { kind: "event", fields: {}, needsConfirm: true } });
    expect(o).toContain("Bản nháp sự kiện");
    expect(o).toContain("Chưa đọc được trường nào");
    expect(o).toMatch(/disabled=""/);
  });
  it("sự kiện: một dòng Thời gian viết đủ thứ, ngày, tháng (không lặp Ngày/Giờ/Bắt đầu, không ISO thô)", () => {
    const o = out({ draft: { kind: "event", fields: { title: "họp", date: "2026-12-24", time: "15:00", durationMin: "45", start: "2026-12-24T15:00" }, needsConfirm: true } });
    expect(o).toContain("Thời gian"); expect(o).toContain("15:00, Thứ Năm"); expect(o).toContain("24 tháng 12");
    expect(o).not.toContain("2026-12-24"); expect(o.match(/<dt>/g)).toHaveLength(3);
    expect(o).toContain("45 phút"); expect(o).toContain("Mở trong ứng dụng Lịch");
    const day = out({ draft: { kind: "event", fields: { title: "sinh nhật", date: "2027-01-01", time: "" }, needsConfirm: true } });
    expect(day).toContain("Thứ Sáu"); expect(day).toContain("cả ngày"); expect(day).not.toMatch(/disabled=""/);
  });
  it("sự kiện chưa rõ ngày giờ: nói rõ còn thiếu gì và khóa nút (trước đây bấm mới báo lỗi)", () => {
    const o = out({ draft: { kind: "event", fields: { title: "họp nhóm", date: "", time: "" }, needsConfirm: true } });
    expect(o).toContain("Chưa rõ ngày giờ"); expect(o).toMatch(/disabled=""/);
  });
  it("nhãn trường lạ lấy chính khóa, viết hoa chữ đầu", () => { expect(fieldLabel(t, "priority")).toBe("Priority"); });
});

describe("chip chế độ và hướng dẫn tiền tố", () => {
  it("chip có nút bỏ chế độ với aria-label; hướng dẫn có đủ 6 tiền tố là nút bấm", () => {
    const c = html(createElement(ModeChip, { mode: "calc", t, onClear: noop }));
    expect(c).toContain("Tính");
    expect(c).toContain('aria-label="Bỏ chế độ Tính"');
    const g = html(createElement(Guide, { t, onFill: noop }));
    expect(g.match(/<button/g)).toHaveLength(6);
    for (const p of [">", "=", "t", "n", "m", "c"]) expect(g).toContain(`<kbd>${p === ">" ? "&gt;" : p}</kbd>`);
    expect(g).toContain("Gõ tiền tố để làm nhanh");
  });
});

describe("Launcher: khung ban đầu (ô rỗng)", () => {
  const out = html(createElement(Launcher));
  it("MỘT ô nhập kiểu combobox gắn listbox; vùng đọc aria-live; hướng dẫn tiền tố khi rỗng", () => {
    expect(out.match(/<input/g)).toHaveLength(1);
    expect(out).toContain('role="combobox"');
    expect(out).toContain('aria-controls="lnc-list"');
    expect(out).toContain('aria-autocomplete="list"');
    expect(out).toContain('id="lnc-list"');
    expect(out).toContain('role="listbox"');
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain("Gõ tiền tố để làm nhanh");
    expect(out).not.toContain("aria-activedescendant");
  });
});

describe("trang cài đặt", () => {
  const s = { ...DEFAULT_LAUNCHER_SETTINGS, folders: ["D:\\Dự án"], scanDrives: true };
  const api = { invoke: vi.fn(async () => undefined) };
  const out = html(createElement(LauncherSettings, { vi: true, settings: s, onSettings: noop, api, launcherHotkey: "CommandOrControl+Alt+Space", otherHotkeys: [], onTopSetting: noop }));
  it("có công tắc cho Launcher, chỉ mục tệp, quét ổ đĩa, tần suất, từng nguồn (15) và các nút Xóa lịch sử, Dựng lại chỉ mục", () => {
    expect(out.match(/role="switch"/g)!.length).toBe(4 + LAUNCHER_GROUPS.length);
    expect(out).toContain("Xóa lịch sử");
    expect(out).toContain("Dựng lại chỉ mục");
    expect(out).toContain("Phím tắt mở Launcher");
  });
  it("ghi chú không quét ổ đĩa khi chưa cho phép, danh sách thư mục có nút bỏ có nhãn, cảnh báo khi bật quét ổ đĩa", () => {
    expect(out).toContain("Không quét ổ đĩa nếu bạn chưa cho phép");
    expect(out).toContain("D:\\Dự án");
    expect(out).toContain("Bỏ thư mục D:\\Dự án");
    expect(out).toContain("có thể chậm, tốn pin");
    expect(html(createElement(LauncherSettings, { vi: true, settings: { ...s, scanDrives: false, folders: [] }, onSettings: noop, api }))).toContain("bộ mặc định an toàn");
  });
  it("không truyền onTopSetting thì ẩn dòng phím tắt; không có cầu nối thì báo chưa sẵn sàng; tiếng Anh dùng chuỗi en", () => {
    expect(html(createElement(LauncherSettings, { vi: true, settings: s, onSettings: noop, api }))).not.toContain("Phím tắt mở Launcher");
    expect(html(createElement(LauncherSettings, { vi: true, settings: s, onSettings: noop }))).toContain("chưa sẵn sàng");
    expect(html(createElement(LauncherSettings, { vi: false, settings: s, onSettings: noop, api }))).toContain("Rebuild index");
  });
});

describe("chuỗi i18n (vi + en)", () => {
  const { vi, en } = lncDict as unknown as { vi: Record<string, string>; en: Record<string, string> };
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  it("cùng bộ khóa, cùng biến {x}, không rỗng, không gạch dài, khóa không có dấu chấm", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const k of Object.keys(vi)) {
      expect(k).not.toContain(".");
      expect(vi[k]!.trim().length, k).toBeGreaterThan(0);
      expect(en[k]!.trim().length, k).toBeGreaterThan(0);
      expect(vars(vi[k]!), k).toEqual(vars(en[k]!));
      expect(vi[k]! + en[k]!, k).not.toMatch(/[—–]/);
    }
  });
  it("mỗi nhóm của hợp đồng có nhãn dự phòng; makeLt thay biến và lùi về khóa", () => {
    for (const g of LAUNCHER_GROUPS) expect(GROUP_KEY[g], g).toBeTruthy();
    for (const k of Object.values(GROUP_KEY)) expect(vi[k]).toBeTruthy();
    expect(makeLt("en")("noneTitle", { q: "abc" })).toBe("No results for “abc”");
    expect(t("srCount", { n: 3 })).toContain("3 kết quả");
    expect(t("không-có" as never)).toBe("không-có");
  });
});

// ───────────────────────── Kiểm tĩnh mã nguồn và CSS ─────────────────────────
const root = join(__dirname, "..", "..", "src", "renderer");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const cssNew = strip(readFileSync(join(root, "styles", "launcher.css"), "utf8"));
const cssBase = strip(readFileSync(join(root, "launcher.css"), "utf8"));
const sources = [join(root, "Launcher.tsx"), join(root, "launcher-main.tsx"), ...readdirSync(join(root, "launcher")).map((f) => join(root, "launcher", f))];

describe("CSS của Launcher", () => {
  it("không màu viết cứng; chỉ var(--ai-*); có giảm chuyển động (hệ thống + data-motion) và forced-colors", () => {
    for (const css of [cssNew, cssBase]) expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(cssNew).toContain("prefers-reduced-motion");
    expect(cssNew).toContain('data-motion="reduced"');
    expect(cssNew).toContain("forced-colors: active");
  });
  it("mọi lớp ở styles/launcher.css đều có tiền tố lnc-; không tự đặt html/body (tệp này cũng nạp ở island và Cài đặt)", () => {
    const classes = [...cssNew.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!);
    const foreign = [...new Set(classes)].filter((c) => !c.startsWith("lnc-") && c !== "lnc" && !c.startsWith("ai-") && c !== "is-on" && c !== "is-err");
    expect(foreign).toEqual([]);
    expect(cssNew).not.toMatch(/(^|\n)\s*(html|body|#root)\s*[,{]/);
  });
  it("không cuộn trong cuộn: chỉ danh sách kết quả được cuộn (cửa sổ thấp / chữ lớn); chỉ animate transform/opacity", () => {
    expect([...cssNew.matchAll(/([^{}]+)\{[^{}]*overflow(?:-y)?:\s*(?:auto|scroll)/g)].map((m) => m[1]!.trim())).toEqual([".lnc-list"]);
    const anims = [...cssNew.matchAll(/@keyframes[^{]+\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]!);
    expect(anims.length).toBeGreaterThan(0);
    for (const a of anims) for (const body of [...a.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!)) for (const p of [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!)) expect(["opacity", "transform"], p).toContain(p);
    expect(cssNew).not.toMatch(/transition:[^;]*(width|height|top|left|margin|padding)/);
  });
  it("vùng bấm ≥ 44 px (--ai-hit) cho dòng, nút hướng dẫn, ô nhập", () => {
    for (const sel of [".lnc-row", ".lnc-guide-btn", ".lnc-input", ".lnc-folder-in", ".lnc-source"]) expect(cssNew).toMatch(new RegExp(`${sel.replace(".", "\\.")}[^{]*\\{[^}]*min-height:\\s*var\\(--ai-hit\\)`));
  });
});

describe("mã nguồn Launcher", () => {
  it("không emoji và không ký tự mũi tên/hình học làm icon (cổng design-gates)", () => {
    for (const f of sources) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F]/u);
      expect(s, f).not.toMatch(/[\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u);
    }
  });
  it("không màu viết cứng trong .tsx; không vi/en viết cứng rẽ nhánh trong Launcher.tsx", () => {
    for (const f of sources.filter((x) => x.endsWith(".tsx"))) expect(readFileSync(f, "utf8"), f).not.toMatch(/#[0-9a-fA-F]{6}\b|rgba?\(/);
    expect(readFileSync(join(root, "Launcher.tsx"), "utf8")).not.toMatch(/\bvi \?/);
  });
  it("kết nối: Launcher dùng useLauncher (không gọi window.island trực tiếp cho truy vấn) và launcher-main nạp CSS mới", () => {
    const l = readFileSync(join(root, "Launcher.tsx"), "utf8");
    expect(l).toContain("useLauncher(");
    expect(l).not.toContain('"launcher:query"');
    expect(readFileSync(join(root, "launcher-main.tsx"), "utf8")).toContain('./styles/launcher.css');
    expect(readFileSync(join(root, "launcher", "bridge.ts"), "utf8")).toContain('invoke("query"');
  });
});
