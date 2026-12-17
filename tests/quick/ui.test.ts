import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { QUICK_TOOLS, type QuickToolInfo } from "../../src/core/m8-types";
import { clocksFor } from "../../src/core/quick-clocks";
import { describeColor, quickPalette } from "../../src/core/quick-color";
import { DEFAULT_QUICK_X } from "../../src/main/settings-fragments/quick";
import { createQuickApi, parseAction, parseRun } from "../../src/renderer/quick/api";
import { ClocksView } from "../../src/renderer/quick/Clocks";
import { ColorPickerView, runEyeDropper, EYE_INSTANT_CANCEL_MS } from "../../src/renderer/quick/ColorPicker";
import { dict, makeTq } from "../../src/renderer/quick/i18n";
import { diffText, enabledTools, errorText, eyeDropperOutcome, hasEyeDropper, reasonText, toolKey } from "../../src/renderer/quick/model";
import { QuickPanelView } from "../../src/renderer/quick/QuickPanel";
import { QuickSettingsView } from "../../src/renderer/quick/QuickSettings";
import { ScreenshotView } from "../../src/renderer/quick/Screenshot";
import { UnitConverterView } from "../../src/renderer/quick/UnitConverter";

const ROOT = resolve(__dirname, "..", "..");
const t = makeTq("vi");
const en = makeTq("en");
const html = (n: ReactNode) => renderToStaticMarkup(n as never);
const info = (id: QuickToolInfo["id"], over: Partial<QuickToolInfo> = {}): QuickToolInfo => ({ id, groups: ["dev"], icon: "tools", enabled: true, available: true, ...over });

describe("i18n", () => {
  it("vi và en cùng bộ khóa, không rỗng, cùng biến chèn; có tên + mô tả cho mọi công cụ và nhóm", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const id of QUICK_TOOLS) { expect(dict.vi).toHaveProperty(toolKey(id)); expect(dict.vi).toHaveProperty(toolKey(id, "_d")); }
    for (const g of ["dev", "office", "student", "creator", "gamer", "media"]) expect(dict.vi).toHaveProperty(`group_${g}`);
  });
  it("chèn biến; khóa lạ trả về chính nó", () => {
    expect(t("pickCopied", { hex: "#fff" })).toBe("Đã chép #fff");
    expect(en("pickCopied", { hex: "#fff" })).toBe("Copied #fff");
    expect(t("nope" as never)).toBe("nope");
  });
});

describe("model", () => {
  it("diffText", () => {
    expect(diffText(t, 0)).toBe("Cùng giờ với máy bạn");
    expect(diffText(t, 180)).toBe("3 giờ sớm hơn máy bạn");
    expect(diffText(t, -330)).toBe("5 giờ 30 phút muộn hơn máy bạn");
    expect(diffText(en, 90)).toBe("1 h 30 min ahead of your PC");
  });
  it("errorText / reasonText: map mã lỗi, cancelled không phải lỗi", () => {
    expect(errorText(t, "disabled")).toBe("Công cụ chưa được bật.");
    expect(errorText(en, "write-failed")).toBe("Could not save the image.");
    expect(errorText(t, "cancelled")).toBeNull();
    expect(errorText(t, undefined, "x")).toBe("x");
    expect(errorText(t, "no-convert")).toBe(t("errGeneric"));
    expect(reasonText(en, "Cần Live Activity API (Gói 9)")).toBe("Needs the Live Activity API (Package 9)");
    expect(reasonText(t, "Chưa nối bộ đổi đơn vị")).toBe("Chưa nối bộ đổi đơn vị");
  });
  it("enabledTools / EyeDropper", () => {
    expect(enabledTools([info("clocks"), info("units", { enabled: false })]).map((x) => x.id)).toEqual(["clocks"]);
    expect(hasEyeDropper({ EyeDropper: class {} })).toBe(true);
    expect(hasEyeDropper({})).toBe(false);
    expect(hasEyeDropper(undefined)).toBe(false);
    expect(eyeDropperOutcome({ name: "AbortError" })).toBe("cancelled");
    expect(eyeDropperOutcome(new Error("x"))).toBe("failed");
    expect(eyeDropperOutcome(null)).toBe("failed");
  });
});

describe("api: kiểm kết quả từ main", () => {
  it("list lọc mục hỏng, ném khi không phải mảng", async () => {
    expect(await createQuickApi(async () => [{ id: "clocks", groups: [] }, { nope: 1 }, null]).list()).toHaveLength(1);
    await expect(createQuickApi(async () => ({})).list()).rejects.toThrow();
  });
  it("run: action lạ → none, tab không phải chuỗi → none", () => {
    expect(parseAction({ kind: "rm" })).toEqual({ kind: "none" });
    expect(parseAction({ kind: "openTab", tab: 5 })).toEqual({ kind: "none" });
    expect(parseAction({ kind: "pickRepo", repos: [{ name: "a", dir: "C:\\a" }, { x: 1 }] })).toEqual({ kind: "pickRepo", repos: [{ name: "a", dir: "C:\\a" }] });
    expect(parseRun({ ok: true, action: { kind: "openTab", tab: "today" }, message: "" })).toEqual({ ok: true, action: { kind: "openTab", tab: "today" }, message: "" });
    expect(parseRun(null)).toEqual({ ok: false, action: { kind: "none" }, message: "" });
  });
  it("gọi đúng tên kênh và tham số", async () => {
    const inv = vi.fn(async (n: string) => (n === "pickColor" ? { ok: true, recent: ["#fff"] } : { ok: true }));
    const api = createQuickApi(inv);
    await api.pickColor();
    await api.pickColor("#112233");
    await api.run("repo", { dir: "C:\\a" });
    await api.convert("5 km");
    await api.capture();
    expect(inv.mock.calls).toEqual([["pickColor"], ["pickColor", "#112233"], ["run", "repo", { dir: "C:\\a" }], ["convert", "5 km"], ["capture"]]);
  });
  it("thiếu cầu IPC → reject, không ném đồng bộ", async () => {
    await expect(createQuickApi().list()).rejects.toThrow();
  });
});

describe("ColorPickerView", () => {
  const base = { t, status: "idle" as const, color: null, copied: null, recent: [], palette: quickPalette(), onPick: vi.fn(), onSwatch: vi.fn() };
  it("nút chọn có chữ, bảng màu 16 ô có nhãn, không màu → chưa có giá trị", () => {
    const h = html(createElement(ColorPickerView, base));
    expect(h).toContain("Chọn màu từ màn hình");
    expect((h.match(/class="qkt-swatch"/g) ?? []).length).toBe(16);
    expect(h).toContain("Chưa chọn màu nào.");
    expect(h).not.toContain("qkt-values");
  });
  it("hiện hex/rgb/hsl và thông báo đã chép", () => {
    const color = describeColor("#4080bf")!;
    const h = html(createElement(ColorPickerView, { ...base, color, copied: true, recent: ["#4080bf"] }));
    expect(h).toContain("#4080bf");
    expect(h).toContain("rgb(64, 128, 191)");
    expect(h).toContain("hsl(210, 50%, 50%)");
    expect(h).toContain("Đã chép #4080bf");
    expect(h).toContain('aria-label="Màu #4080bf, bấm để chép"');
  });
  it("trạng thái: không hỗ trợ → nút tắt; lỗi focus → gợi ý", () => {
    expect(html(createElement(ColorPickerView, { ...base, status: "unsupported" }))).toMatch(/disabled/);
    expect(html(createElement(ColorPickerView, { ...base, status: "failed" }))).toContain("tập trung");
    expect(html(createElement(ColorPickerView, { ...base, status: "picking" }))).toContain("Esc");
  });
});

describe("ClocksView", () => {
  const T = Date.UTC(2026, 6, 1, 12, 0);
  const { clocks } = clocksFor(["Asia/Tokyo", "America/New_York"], T, "Asia/Ho_Chi_Minh");
  const base = { t, clocks, invalid: [], editable: true, suggestions: ["Asia/Tokyo"], draft: "", error: null, onDraft: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn() };
  it("giờ, ban ngày/đêm, độ lệch, nút xóa có nhãn", () => {
    const h = html(createElement(ClocksView, base));
    expect(h).toContain("21:00");
    expect(h).toContain("08:00");
    expect(h).toContain("ban đêm");
    expect(h).toContain("ban ngày");
    expect(h).toContain("2 giờ sớm hơn máy bạn");
    expect(h).toContain('aria-label="Bỏ Tokyo"');
  });
  it("chỉ xem: không có form; lỗi hiện chữ", () => {
    expect(html(createElement(ClocksView, { ...base, editable: false }))).not.toContain("<form");
    expect(html(createElement(ClocksView, { ...base, error: "invalid" }))).toContain("Không có múi giờ tên này");
    expect(html(createElement(ClocksView, { ...base, error: "duplicate" }))).toContain("đã có");
    expect(html(createElement(ClocksView, { ...base, invalid: ["x/y"] }))).toContain("x/y");
    expect(html(createElement(ClocksView, { ...base, clocks: [] }))).toContain("Chưa có múi giờ nào.");
  });
});

describe("UnitConverterView / ScreenshotView", () => {
  it("đổi đơn vị: kết quả, lỗi, nút tắt khi rỗng", () => {
    const base = { t, query: "5 km", busy: false, result: null, onQuery: vi.fn(), onSubmit: vi.fn() };
    expect(html(createElement(UnitConverterView, { ...base, result: { ok: true, text: "5 km = 3.107 mi" } }))).toContain("5 km = 3.107 mi");
    expect(html(createElement(UnitConverterView, { ...base, result: { ok: false, text: "Không đổi được: x" } }))).toContain('aria-invalid="true"');
    expect(html(createElement(UnitConverterView, { ...base, query: "" }))).toMatch(/disabled/);
  });
  it("chụp màn hình: ghi chú riêng tư luôn hiện, hiện thư mục", () => {
    const h = html(createElement(ScreenshotView, { t, busy: false, folder: "D:\\Shots", result: { ok: true, text: "Đã lưu: D:\\Shots\\a.png" }, onCapture: vi.fn() }));
    expect(h).toContain("không gửi đi đâu");
    expect(h).toContain("riêng tư");
    expect(h).toContain("D:\\Shots");
    expect(html(createElement(ScreenshotView, { t, busy: false, folder: "", result: null, onCapture: vi.fn() }))).toContain("Mặc định");
  });
});

describe("QuickPanelView", () => {
  const base = { t, state: "ready" as const, tools: [info("today"), info("clocks"), info("units", { available: false, reason: "Chưa nối bộ đổi đơn vị" })], openId: null, status: "", onToggle: vi.fn(), onRetry: vi.fn(), renderBody: vi.fn(() => "BODY") };
  it("không công cụ nào bật → trạng thái trống có hướng dẫn", () => {
    const h = html(createElement(QuickPanelView, { ...base, tools: [] }));
    expect(h).toContain("Chưa bật công cụ nào");
    expect(h).toContain("không hiện mặc định");
  });
  it("mỗi công cụ một thẻ; thân thẻ KHÔNG được dựng khi đóng (lazy)", () => {
    const rb = vi.fn(() => "BODY");
    const h = html(createElement(QuickPanelView, { ...base, renderBody: rb }));
    expect((h.match(/<li class="qkt-card/g) ?? []).length).toBe(3);
    expect(h).not.toContain("BODY");
    expect(h).toContain('aria-expanded="false"');
    expect(h).toContain("Chưa dùng được: Chưa nối bộ đổi đơn vị");
  });
  it("thẻ đang mở dựng thân một lần; công cụ chạy ngay (today) không có aria-expanded", () => {
    const rb = vi.fn(() => "BODY");
    const h = html(createElement(QuickPanelView, { ...base, openId: "clocks", renderBody: rb }));
    expect(rb).toHaveBeenCalledTimes(1);
    expect(h).toContain("BODY");
    expect(h).toContain('aria-expanded="true"');
    const today = h.slice(h.indexOf('data-tool="today"'), h.indexOf('data-tool="clocks"'));
    expect(today).not.toContain("aria-expanded");
  });
  it("tải/lỗi/trạng thái", () => {
    expect(html(createElement(QuickPanelView, { ...base, state: "loading" }))).toContain("Đang tải công cụ");
    expect(html(createElement(QuickPanelView, { ...base, state: "error" }))).toContain("Thử lại");
    expect(html(createElement(QuickPanelView, { ...base, status: "Đã mở terminal ở C:\\a" }))).toContain('role="status"');
  });
  it("công cụ không dùng được có nút tắt và nhãn nêu lý do", () => {
    const h = html(createElement(QuickPanelView, { ...base, tools: [info("units", { available: false, reason: "Chưa nối bộ đổi đơn vị" })] }));
    expect(h).toMatch(/disabled=""/);
    expect(h).toContain("Chưa dùng được");
  });
});

describe("QuickSettingsView", () => {
  const props = { t, settings: { ...DEFAULT_QUICK_X }, tools: {}, dirDraft: "", dirError: false, onGroup: vi.fn(), onTool: vi.fn(), onSuggest: vi.fn(), onDirDraft: vi.fn(), onDirCommit: vi.fn(), onDirChoose: vi.fn(), onDirClear: vi.fn(), clocks: "CLOCKS" };
  it("mặc định: 6 nhóm, 10 công cụ đều tắt, có ghi chú riêng tư, không có nút gợi ý", () => {
    const h = html(createElement(QuickSettingsView, props));
    for (const g of ["Lập trình", "Văn phòng", "Học sinh, sinh viên", "Sáng tạo", "Chơi game", "Xem phim, nghe nhạc"]) expect(h).toContain(g);
    expect((h.match(/role="switch"/g) ?? []).length).toBe(QUICK_TOOLS.length);
    expect(h).not.toContain('aria-checked="true"');
    expect(h).toContain("không bao giờ được gửi đi");
    expect(h).not.toContain("Bật các công cụ gợi ý");
  });
  it("chọn nhóm → gợi ý công cụ (chưa bật); nhóm không có công cụ riêng được nói rõ", () => {
    const h = html(createElement(QuickSettingsView, { ...props, settings: { ...DEFAULT_QUICK_X, groups: ["dev", "media"] } }));
    expect(h).toContain("Bật các công cụ gợi ý");
    expect(h).toContain("Mở terminal");
    expect(h).toContain("chưa có công cụ nhanh riêng");
    expect(h).not.toContain('aria-checked="true"');
  });
  it("công cụ không dùng được: công tắc tắt và nêu lý do; lỗi thư mục có chữ", () => {
    const h = html(createElement(QuickSettingsView, { ...props, tools: { units: info("units", { available: false, reason: "Chưa nối bộ đổi đơn vị", enabled: false }) }, dirError: true }));
    expect(h).toContain("Chưa dùng được");
    expect(h).toContain("Cần đường dẫn đầy đủ");
  });
});

describe("CSS quick.css", () => {
  const css = readFileSync(resolve(ROOT, "src/renderer/styles/quick.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("mọi lớp cấp đầu có tiền tố qkt-", () => {
    const tops = [...css.matchAll(/(?:^|[,}])\s*\.([a-zA-Z][\w-]*)/gm)].map((m) => m[1]!);
    expect(tops.length).toBeGreaterThan(20);
    expect(tops.filter((c) => c !== "qkt" && !c.startsWith("qkt-"))).toEqual([]);
  });
  it("không màu viết cứng, không font-size px, không padding/margin/gap bằng px", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(css).not.toMatch(/font-size:\s*[\d.]+px/);
    expect(css).not.toMatch(/(?:padding|margin|gap)[\w-]*:[^;]*\b\d+px/);
  });
  it("chỉ animate transform/opacity", () => {
    expect(css).not.toMatch(/transition:[^;]*\b(width|height|top|left|margin|box-shadow|all)\b/);
  });
});

describe("runEyeDropper: focus của island và phân biệt hủy với lỗi", () => {
  const abort = () => Object.assign(new Error("The user canceled the selection."), { name: "AbortError" });
  const mk = () => { const calls: string[] = []; return { calls, focus: { enter: async () => { calls.push("enter"); }, leave: async () => { calls.push("leave"); } } }; };
  it("chọn được màu: bật focus trước, trả focus sau", async () => {
    const f = mk();
    const r = await runEyeDropper(async () => { f.calls.push("open"); return { sRGBHex: "#abcdef" }; }, f.focus);
    expect(r).toEqual({ kind: "picked", hex: "#abcdef" });
    expect(f.calls).toEqual(["enter", "open", "leave"]);
  });
  it("người dùng bấm Esc sau một lúc → cancelled; hủy tức thì (mất focus) → failed", async () => {
    let t = 1000;
    const slow = mk();
    expect(await runEyeDropper(async () => { t += EYE_INSTANT_CANCEL_MS + 500; throw abort(); }, slow.focus, () => t)).toEqual({ kind: "cancelled" });
    expect(slow.calls.at(-1)).toBe("leave");
    t = 1000;
    expect(await runEyeDropper(async () => { t += 20; throw abort(); }, mk().focus, () => t)).toEqual({ kind: "failed" });
  });
  it("lỗi khác → failed, vẫn trả focus; bật focus lỗi thì vẫn thử mở", async () => {
    const f = mk();
    expect(await runEyeDropper(async () => { throw new Error("NotAllowed"); }, f.focus)).toEqual({ kind: "failed" });
    expect(f.calls.at(-1)).toBe("leave");
    const broken = { enter: async () => { throw new Error("x"); }, leave: async () => { throw new Error("y"); } };
    expect(await runEyeDropper(async () => ({ sRGBHex: "#000000" }), broken)).toEqual({ kind: "picked", hex: "#000000" });
  });
});

describe("bộ chứa render lần đầu (SSR) không vỡ và không gọi IPC khi chưa có hiệu ứng", () => {
  it("QuickPanel hiện khung tải; không gọi api.list lúc render (chỉ trong effect)", async () => {
    const { QuickPanel } = await import("../../src/renderer/quick/QuickPanel");
    const api = { list: vi.fn(async () => []), run: vi.fn(), convert: vi.fn(), clocks: vi.fn(), pickColor: vi.fn(), capture: vi.fn() };
    const h = html(createElement(QuickPanel, { settings: { enabled: ["clocks"], groups: [], clocks: ["UTC"] }, api }));
    expect(h).toContain("Đang tải công cụ");
    expect(api.run).not.toHaveBeenCalled();
    expect(api.pickColor).not.toHaveBeenCalled();
    expect(api.capture).not.toHaveBeenCalled();
  });
  it("QuickSettings dựng đủ nhóm, công cụ và ô thư mục", async () => {
    const { QuickSettings } = await import("../../src/renderer/quick/QuickSettings");
    const api = { list: vi.fn(async () => []), run: vi.fn(), convert: vi.fn(), clocks: vi.fn(), pickColor: vi.fn(), capture: vi.fn() };
    const h = html(createElement(QuickSettings, { vi: false, settings: DEFAULT_QUICK_X, onSettings: vi.fn(), api }));
    expect(h).toContain("Quick tools");
    expect(h).toContain("Screenshot folder");
    expect((h.match(/role="switch"/g) ?? []).length).toBe(QUICK_TOOLS.length);
  });
});
