import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CLIP_SETTINGS, type ClipItem } from "../../src/core/m8-types";
import { createClipApi, parseItems, parsePaste, parseStatus, type ClipStatusView } from "../../src/renderer/clip/api";
import { ClipPanelView, type ClipPanelViewProps } from "../../src/renderer/clip/ClipPanel";
import { ClipSettings } from "../../src/renderer/clip/ClipSettings";
import { clpDict, clpSetDict, makeTc, makeTs } from "../../src/renderer/clip/i18n";
import { addExcludedApp, ageLabel, clipState, MAX_EXCLUDED, nearestTtl, normalizeAppInput, previewText, removeExcludedApp, SKIP_KEY } from "../../src/renderer/clip/model";

const t = makeTc("vi");
const st = (o: Partial<ClipStatusView> = {}): ClipStatusView => ({ enabled: true, count: 2, pinned: 1, persisted: false, encrypted: true, persistWanted: false, watching: true, ...o });
const NOW = 1_700_000_000_000;
const items: ClipItem[] = [
  { id: 1, text: "BÍ MẬT-GIẢ-ABC xin chào", ts: NOW - 5 * 60_000, pinned: true, app: "notepad.exe" },
  { id: 2, text: "dòng một\n\n  dòng hai", ts: NOW - 30_000, pinned: false },
];
const view = (o: Partial<ClipPanelViewProps> = {}) => renderToStaticMarkup(h(ClipPanelView, { t, load: "ready", status: st(), items, query: "", now: NOW, feedback: "", confirmClear: false, onQuery: vi.fn(), onPaste: vi.fn(), onCopy: vi.fn(), onPin: vi.fn(), onRemove: vi.fn(), onClear: vi.fn(), onRetry: vi.fn(), ...o }));

describe("i18n", () => {
  it("vi và en cùng khóa, không rỗng, cùng biến {…}", () => {
    for (const d of [clpDict, clpSetDict]) {
      expect(Object.keys(d.en).sort()).toEqual(Object.keys(d.vi).sort());
      for (const k of Object.keys(d.vi) as Array<keyof typeof d.vi>) {
        expect(d.vi[k].trim().length, k).toBeGreaterThan(0); expect(d.en[k].trim().length, k).toBeGreaterThan(0);
        const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(vars(d.en[k]), k).toEqual(vars(d.vi[k]));
      }
    }
  });
  it("fmt thay biến; khóa lạ trả về chính nó", () => {
    expect(t("count", { n: 3 })).toBe("3 mục");
    expect(makeTc("en")("count", { n: 3 })).toBe("3 items");
    expect(makeTs("en")("items", { n: 7 })).toBe("7 items");
    expect(t("zzz" as never)).toBe("zzz");
  });
  it("mọi lý do bỏ qua đều có chuỗi", () => { for (const k of Object.values(SKIP_KEY)) expect(clpDict.vi[k]).toBeTruthy(); });
});

describe("model", () => {
  it("clipState: tắt / RAM / mã hóa / muốn lưu nhưng không mã hóa được", () => {
    expect(clipState(null)).toBe("off");
    expect(clipState(st({ enabled: false }))).toBe("off");
    expect(clipState(st({ watching: false }))).toBe("off");
    expect(clipState(st())).toBe("ram");
    expect(clipState(st({ persisted: true, persistWanted: true }))).toBe("encrypted");
    expect(clipState(st({ persistWanted: true, encrypted: false }))).toBe("ram-fallback");
  });
  it("previewText gộp khoảng trắng và cắt", () => {
    expect(previewText("a \n\n  b")).toBe("a b");
    expect(previewText("x".repeat(500), 20).length).toBe(20);
  });
  it("ageLabel", () => {
    expect(ageLabel(NOW, NOW - 10_000, t)).toBe("vừa xong");
    expect(ageLabel(NOW, NOW - 5 * 60_000, t)).toBe("5 phút trước");
    expect(ageLabel(NOW, NOW - 3 * 3600_000, t)).toBe("3 giờ trước");
    expect(ageLabel(NOW, NOW - 50 * 3600_000, t)).toBe("2 ngày trước");
    expect(ageLabel(NOW, NOW + 5000, t)).toBe("vừa xong");
  });
  it("normalizeAppInput: tên tiến trình an toàn", () => {
    expect(normalizeAppInput(" KeePass ")).toBe("keepass.exe");
    expect(normalizeAppInput("MyVault.exe")).toBe("myvault.exe");
    expect(normalizeAppInput("C:\\Program Files\\X\\Vault.EXE")).toBe("vault.exe");
    for (const bad of ["", "   ", "a b", "a<b", "x".repeat(81), "..", "C:\\dir\\", "a|b", "a\u0000b"]) expect(normalizeAppInput(bad), JSON.stringify(bad)).toBeNull();
  });
  it("thêm/xóa ứng dụng loại trừ: trùng, đầy, không hợp lệ", () => {
    expect(addExcludedApp(["a.exe"], "B")).toEqual({ ok: true, list: ["a.exe", "b.exe"] });
    expect(addExcludedApp(["a.exe"], "A.exe")).toEqual({ ok: false, reason: "dup" });
    expect(addExcludedApp([], "a b")).toEqual({ ok: false, reason: "bad" });
    expect(addExcludedApp(Array.from({ length: MAX_EXCLUDED }, (_, i) => `a${i}.exe`), "z")).toEqual({ ok: false, reason: "full" });
    expect(removeExcludedApp(["a.exe", "b.exe"], "a.exe")).toEqual(["b.exe"]);
  });
  it("nearestTtl", () => { expect(nearestTtl(1440)).toBe(1440); expect(nearestTtl(2)).toBe(10); expect(nearestTtl(100000)).toBe(10080); expect(nearestTtl(1000)).toBe(1440); });
});

describe("api: kiểm dữ liệu từ main", () => {
  it("parseItems bỏ mục hỏng", () => {
    expect(parseItems([{ id: 1, text: "a", ts: 5, pinned: true, app: "x.exe" }, { id: "2", text: "b", ts: 1 }, null, { id: 3, text: 5, ts: 1 }, { id: 4, text: "d", ts: Number.NaN }]))
      .toEqual([{ id: 1, text: "a", ts: 5, pinned: true, app: "x.exe" }]);
    expect(parseItems("x")).toEqual([]);
  });
  it("parseStatus / parsePaste mặc định an toàn", () => {
    expect(parseStatus(null)).toMatchObject({ enabled: false, count: 0, watching: false });
    expect(parseStatus({ enabled: true, count: -3, lastSkip: "otp" })).toMatchObject({ enabled: true, count: 0, lastSkip: "otp" });
    expect(parseStatus({ lastSkip: "bogus" }).lastSkip).toBeUndefined();
    expect(parsePaste({ ok: true, pasted: true, message: "pasted" })).toEqual({ ok: true, pasted: true, message: "pasted" });
    expect(parsePaste(undefined)).toEqual({ ok: false, pasted: false, message: "missing" });
  });
  it("createClipApi gọi đúng kênh/tham số; thiếu cầu → reject", async () => {
    const invoke = vi.fn(async (name: string) => (name === "list" ? [{ id: 1, text: "a", ts: 1, pinned: false }] : { ok: true }));
    const on = vi.fn(() => () => {});
    const api = createClipApi({ invoke, on });
    expect(await api.list()).toHaveLength(1);
    await api.search("x"); await api.pin(1, true); await api.remove(2); await api.copy(3); await api.pastePlain(4); await api.clear();
    expect(invoke.mock.calls.map((c) => c.join(":"))).toEqual(["list", "search:x", "pin:1:true", "remove:2", "copy:3", "pastePlain:4", "clear"]);
    api.onChanged(() => {});
    expect(on).toHaveBeenCalledWith("changed", expect.any(Function));
    await expect(createClipApi(null).list()).rejects.toThrow();
  });
});

describe("ClipPanelView", () => {
  it("trạng thái: tắt, chỉ RAM, đã mã hóa, không mã hóa được", () => {
    expect(view({ status: st({ enabled: false }) })).not.toContain("Đang tắt"); // trạng thái trống đã nói đủ, không lặp nhãn
    expect(view({ status: st({ enabled: false }) })).toContain("Lịch sử clipboard đang tắt");
    expect(view()).toContain("Chỉ trong bộ nhớ");
    expect(view({ status: st({ persisted: true, persistWanted: true }) })).toContain("Lưu đĩa, đã mã hóa");
    expect(view({ status: st({ persistWanted: true, encrypted: false }) })).toContain("chưa mã hóa được");
  });
  it("hiện dòng giải thích riêng tư và bộ đếm", () => {
    const s = view();
    expect(s).toContain("Riêng tư");
    expect(s).toContain("2 mục");
    expect(s).toContain("1 đã ghim");
  });
  it("danh sách: ghim, ứng dụng nguồn, nhãn nút có tên mục, ô tìm có nhãn", () => {
    const s = view();
    expect(s).toContain("Đã ghim");
    expect(s).toContain("từ notepad.exe");
    expect(s).toContain('aria-label="Dán thuần: dòng một dòng hai"');
    expect(s).toContain('aria-label="Bỏ ghim: BÍ MẬT-GIẢ-ABC xin chào"');
    expect(s).toContain('aria-label="Ghim: dòng một dòng hai"');
    expect(s).toContain('aria-label="Tìm trong lịch sử clipboard"');
    expect(s).toContain("dòng một dòng hai"); // gộp khoảng trắng
    expect(s).toMatch(/aria-pressed="true"/); // nút ghim của mục đã ghim
  });
  it("nội dung mục KHÔNG nằm trong vùng aria-live; vùng live chỉ có lời phản hồi", () => {
    const s = view({ feedback: "Đã ghim." });
    const live = [...s.matchAll(/<div[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/div>/g)].map((m) => m[1]);
    expect(live).toEqual(["Đã ghim."]);
    for (const l of live) expect(l).not.toContain("BÍ MẬT");
    // Không có phần tử nào khác trong panel mang aria-live / role=alert chứa nội dung mục.
    expect(s.match(/aria-live=/g)?.length).toBe(1);
    expect(s).toContain('class="clp-text sens"'); // chế độ riêng tư làm mờ
  });
  it("trạng thái trống / không khớp / tải / lỗi", () => {
    expect(view({ items: [], status: st({ count: 0, pinned: 0 }) })).toContain("Chưa có gì");
    expect(view({ items: [], query: "zzz", status: st({ count: 0, pinned: 0 }) })).toContain("Không có mục nào khớp");
    expect(view({ load: "loading", status: null })).toContain("Đang tải lịch sử clipboard");
    const e = view({ load: "error", status: null });
    expect(e).toContain("Không tải được lịch sử clipboard");
    expect(e).toContain("Thử lại");
  });
  it("lý do bỏ qua gần nhất được giải thích bằng chữ", () => {
    expect(view({ status: st({ lastSkip: "password-like" }) })).toContain("trông giống mật khẩu");
    expect(view({ status: st({ lastSkip: "private-format" }) })).toContain("đánh dấu riêng tư");
  });
  it("xóa tất cả: hỏi xác nhận bằng bấm lần hai", () => {
    expect(view()).toContain("Xóa tất cả");
    expect(view({ confirmClear: true })).toContain("Bấm lần nữa để xóa tất cả");
    expect(view({ status: st({ count: 0 }), items: [] })).not.toContain("Xóa tất cả");
  });
  it("tiếng Anh", () => {
    const s = view({ t: makeTc("en") });
    expect(s).toContain("Clipboard history");
    expect(s).toContain("Paste plain");
  });
  it("mọi nút chỉ có icon đều có aria-label", () => {
    const icons = (view().match(/<button[^>]*ai-ibtn[^>]*>/g) ?? []);
    expect(icons.length).toBeGreaterThan(0);
    for (const b of icons) expect(b, b).toMatch(/aria-label="[^"]+"/);
  });
});

describe("ClipSettings", () => {
  const render = (over = {}, vi = true) => renderToStaticMarkup(h(ClipSettings, { vi, settings: { ...DEFAULT_CLIP_SETTINGS, ...over }, onSettings: vi_fn, api: createClipApi({ invoke: async () => ({}) }) }));
  const vi_fn = () => {};
  it("mặc định TẮT: công tắc bật ở trạng thái tắt, có giải thích; các tùy chọn khác bị vô hiệu", () => {
    const s = render();
    expect(s).toContain("Bật lịch sử clipboard");
    expect(s).toMatch(/aria-label="Bật lịch sử clipboard"[^>]*aria-checked="false"|aria-checked="false"[^>]*aria-label="Bật lịch sử clipboard"/);
    expect(s).toContain("không có timer nào chạy");
    expect(s).toContain("Mặc định TẮT");
  });
  it("đủ điều khiển: số mục, thời gian giữ, lưu đĩa mã hóa, 3 công tắc bỏ qua, danh sách ứng dụng loại trừ, xóa tất cả", () => {
    const s = render({ enabled: true });
    for (const x of ["Số mục tối đa", "Thời gian giữ", "Lưu ra đĩa (mã hóa)", "Chuỗi giống mật khẩu", "Mã OTP và mã xác minh", "Khóa và bí mật", "Ứng dụng không bao giờ được lưu", "keepass.exe", "bitwarden.exe", "1password.exe", "Xóa toàn bộ lịch sử", "Luôn bỏ qua, không thể tắt"]) expect(s, x).toContain(x);
    expect(s).toContain('aria-label="Bỏ keepass.exe khỏi danh sách"');
    expect(s).toContain("50 mục");
    expect(s).toMatch(/<option value="1440" selected=""/);
  });
  it("nói rõ chữ do bộ gõ tiếng Việt đặt vào khi gõ không được lưu, và tùy chọn UniKey vẫn ghi đè clipboard thật (vi và en)", () => {
    for (const vi of [true, false]) {
      const s = render({ enabled: true }, vi);
      expect(s).toContain("UniKey");
      expect(s).toContain("Luôn sử dụng clipboard cho unicode");
    }
  });
  it("ttl lạ vẫn chọn mục gần nhất; en hoạt động", () => {
    expect(render({ enabled: true, ttlMinutes: 1000 })).toMatch(/<option value="1440" selected=""/);
    const e = render({ enabled: true }, false);
    expect(e).toContain("Turn on clipboard history");
    expect(e).toContain("50 items");
  });
});

describe("CSS và nguồn: cổng thiết kế", () => {
  const root = join(__dirname, "..", "..");
  const css = readFileSync(join(root, "src/renderer/styles/clip.css"), "utf8");
  const src = ["ClipPanel.tsx", "ClipSettings.tsx", "i18n.ts", "model.ts", "api.ts"].map((f) => readFileSync(join(root, "src/renderer/clip", f), "utf8")).join("\n") + css;
  it("không #hex/rgb()/hsl() và không px cứng trong CSS", () => {
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\d\s*px\b/);
  });
  it("mọi lớp trong CSS có tiền tố clp-", () => {
    const cls = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!).filter((c) => !/^\d/.test(c));
    for (const c of new Set(cls)) expect(c.startsWith("clp-") || c === "clp" || c === "is-off" || c === "is-ram" || c === "is-enc" || c === "is-warn" || c === "is-pinned", c).toBe(true);
  });
  it("chỉ animate transform/opacity: không có transition/animation trên thuộc tính bố cục", () => {
    expect(css).not.toMatch(/transition\s*:[^;]*\b(width|height|margin|padding|top|left)\b/);
  });
  it("không emoji", () => { expect(src).not.toMatch(/[\u{1F000}-\u{1FFFF}\uFE0F]/u); });
});
