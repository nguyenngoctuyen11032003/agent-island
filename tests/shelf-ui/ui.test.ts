import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_SHELF_SETTINGS } from "../../src/core/m8-types";
import { createShelfApi, fromSnapshot, parseViews, type IslandLike } from "../../src/renderer/shelf/api";
import { dict, leftText, makeSh, noteText, skipText } from "../../src/renderer/shelf/i18n";
import { ShelfSettings } from "../../src/renderer/shelf/ShelfSettings";
import { readShelfSettings } from "../../src/renderer/shelf/useShelf";
import { addMessage } from "../../src/renderer/ShelfTab";
import { pasteToShelf } from "../../src/renderer/shelf/paste";

const noHandler = () => new Error("Error invoking remote method 'shf:list': Error: No handler registered for 'shf:list'");

function island(shf: Record<string, (...a: unknown[]) => unknown> | null, legacy: Record<string, (...a: unknown[]) => unknown> = {}) {
  const calls: string[] = [];
  const il: IslandLike = {
    ...(shf ? { shf: { invoke: async (n: string, ...a: unknown[]) => { calls.push(`shf:${n}`); const f = shf[n]; if (!f) throw noHandler(); return f(...a); }, on: (ev: string, cb: (d: unknown) => void) => { calls.push(`on:${ev}`); cb([{ id: "x", name: "n", path: "C:\\n" }]); return () => { calls.push("off"); }; } } } : {}),
    invoke: async (ch: string, ...a: unknown[]) => { calls.push(ch); const f = legacy[ch]; if (!f) throw new Error("legacy?"); return f(...a); },
  };
  return { il, calls };
}

describe("client IPC", () => {
  it("dùng kênh mới shf:*; add trả số mục, lý do giữ đường dẫn, mục bị bỏ qua", async () => {
    const { il, calls } = island({ add: (p, o) => ({ ok: true, added: [{ id: "1", name: "a.bin", path: "C:\\a.bin", note: "too-large" }, { id: "2", name: "b.txt", path: "C:\\b.txt" }], skipped: [{ name: "c", reason: "duplicate" }], rejected: 1, echo: [p, o] }) });
    const r = await createShelfApi(() => il).add(["C:\\a.bin"], "copy");
    expect(r).toEqual({ added: 2, fellBack: [{ name: "a.bin", note: "too-large" }], skipped: [{ name: "c", reason: "duplicate" }], rejected: 1 });
    expect(calls).toEqual(["shf:add"]);
  });
  it("kênh mới thiếu handler → rơi về kênh cũ shelf:*", async () => {
    const { il, calls } = island({}, { "shelf:add": () => 3, "shelf:remove": () => true, "shelf:clear": () => true, "shelf:reveal": () => true, "shelf:share": () => ({ ok: true, url: "u" }) });
    const api = createShelfApi(() => il);
    expect(await api.list()).toBeNull();
    expect((await api.add(["C:\\a"])).added).toBe(3);
    await api.remove("i"); await api.clear(); await api.reveal("i");
    expect((await api.share("i")).url).toBe("u");
    expect(await api.setMode("i", "copy")).toEqual({ ok: false, reason: "unsupported" });
    expect(calls).toEqual(["shf:list", "shf:add", "shelf:add", "shf:remove", "shelf:remove", "shf:clear", "shelf:clear", "shf:reveal", "shelf:reveal", "shf:share", "shelf:share", "shf:setMode"]);
  });
  it("lỗi thật của handler (không phải thiếu kênh) không bị chạy lại bằng kênh cũ", async () => {
    const { il, calls } = island({ add: () => { throw new Error("boom"); } }, { "shelf:add": () => 1 });
    await expect(createShelfApi(() => il).add(["C:\\a"])).rejects.toThrow("boom");
    expect(calls).toEqual(["shf:add"]);
  });
  it("không có cầu IPC: list = null (dùng snapshot), add ném lỗi; onChanged im lặng", async () => {
    const api = createShelfApi(() => undefined);
    expect(await api.list()).toBeNull();
    await expect(api.add(["C:\\a"])).rejects.toThrow();
    expect(api.onChanged(() => {})()).toBeUndefined();
    expect(await api.share("x")).toEqual({ ok: false });
  });
  it("onChanged parse gói và hủy đăng ký", () => {
    const { il, calls } = island({});
    const got: unknown[] = [];
    createShelfApi(() => il).onChanged((l) => got.push(l))();
    expect(got[0]).toMatchObject([{ id: "x", mode: "path", expiresAt: 0, dir: false, source: "C:\\n" }]);
    expect(calls).toEqual(["on:changed", "off"]);
  });
  it("parseViews bỏ gói hỏng; fromSnapshot điền mặc định", () => {
    expect(() => parseViews("x")).toThrow();
    expect(parseViews([{ id: 1 }, null, { id: "a", name: "n", path: "p" }])).toHaveLength(1);
    expect(fromSnapshot({ id: "a", name: "n", path: "p", size: 5, dir: false, addedAt: 1, missing: true })).toMatchObject({ mode: "path", expiresAt: 0, source: "p", missing: true });
  });
});

describe("cài đặt và chuỗi", () => {
  it("readShelfSettings: thiếu/sai → mặc định", () => {
    expect(readShelfSettings(undefined)).toEqual(DEFAULT_SHELF_SETTINGS);
    expect(readShelfSettings({ mode: "copy", enabled: false, autoCleanMinutes: "x", maxCopyMB: 10, showSize: false })).toEqual({ enabled: false, mode: "copy", autoCleanMinutes: 240, maxCopyMB: 10, showSize: false });
    expect(readShelfSettings({ mode: "rm" }).mode).toBe("path");
  });
  it("vi và en có cùng bộ khóa; mọi lý do đều có chữ", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) {
      const t = makeSh(lang);
      for (const n of ["dir", "too-large", "budget", "unc", "copy-failed"]) expect(noteText(t, n)).not.toBe(n);
      for (const r of ["invalid", "missing", "duplicate", "link", "limit", "disabled"]) expect(skipText(t, r)).not.toBe(r);
    }
    expect(leftText(makeSh("vi"), 45)).toBe("tự dọn sau 45 phút");
    expect(leftText(makeSh("en"), 90)).toBe("auto-clean in 2 h");
  });
  it("addMessage: số mục + lý do chuyển chế độ / lý do không thêm được", () => {
    const t = makeSh("vi");
    expect(addMessage(t, { added: 2, fellBack: [], skipped: [], rejected: 0 })).toBe("Đã thêm 2 mục vào kệ");
    expect(addMessage(t, { added: 1, fellBack: [{ name: "a", note: "too-large" }], skipped: [], rejected: 0 })).toContain("lớn hơn giới hạn");
    expect(addMessage(t, { added: 0, fellBack: [], skipped: [{ name: "a", reason: "duplicate" }], rejected: 0 })).toContain("Đã có trên kệ");
  });
});

describe("ShelfSettings (render tĩnh)", () => {
  const html = (vi: boolean, s = DEFAULT_SHELF_SETTINGS) => renderToStaticMarkup(createElement(ShelfSettings, { vi, settings: s, onSettings: () => {} }));
  it("hiện đủ điều khiển, nhãn đúng ngôn ngữ", () => {
    const vn = html(true), en = html(false);
    for (const k of ["sEnabled", "sMode", "sAutoClean", "sMaxCopy", "sShowSize"] as const) { expect(vn).toContain(dict.vi[k]); expect(en).toContain(dict.en[k]); }
    expect(vn).toContain("Giữ đường dẫn");
    expect(en).toContain("Keep path");
    expect(vn).toContain('role="switch"');
    expect(vn).toContain('role="radiogroup"');
  });
  it("mức tự dọn/giới hạn lạ vẫn được hiện đúng (không đổi âm thầm); tắt Shelf thì vô hiệu các ô phụ", () => {
    const h = html(true, { ...DEFAULT_SHELF_SETTINGS, autoCleanMinutes: 90, maxCopyMB: 77, enabled: false });
    expect(h).toContain("90 phút");
    expect(h).toContain("77 MB");
    expect(h).toContain("disabled");
  });
});

describe("ShelfTab (render tĩnh)", async () => {
  const { ShelfTab } = await import("../../src/renderer/ShelfTab");
  const { LangContext } = await import("../../src/renderer/i18n");
  const items = [
    { id: "a1", name: "bao-cao.pdf", path: "C:\\x\\bao-cao.pdf", size: 1536, dir: false, addedAt: 1, mode: "path", source: "C:\\x\\bao-cao.pdf", expiresAt: 0, note: "too-large" },
    { id: "b2", name: "anh.png", path: "C:\\data\\shelf-copies\\b2\\anh.png", size: 2 * 1024 * 1024, dir: false, addedAt: 1, mode: "copy", source: "C:\\x\\anh.png", expiresAt: Date.now() + 45 * 60_000 },
    { id: "c3", name: "mat.txt", path: "C:\\x\\mat.txt", size: 1, dir: false, addedAt: 1, missing: true },
    { id: "d4", name: "thu-muc", path: "C:\\x\\thu-muc", size: 0, dir: true, addedAt: 1 },
  ];
  const render = (lang: "vi" | "en", settings?: unknown) => renderToStaticMarkup(createElement(LangContext.Provider, { value: lang }, createElement(ShelfTab, { items: items as never, setToast: () => {}, settings })));
  it("hiện dung lượng từng mục + tổng, chế độ, hạn, lý do, trạng thái mất, nút thêm tệp có nhãn", () => {
    const h = render("vi", { showSize: true });
    expect(h).toContain("1.5 KB");
    expect(h).toContain("2.0 MB");
    expect(h).toContain("4 mục · 2.0 MB · bản sao 2.0 MB");
    expect(h).toContain("tự dọn sau 45 phút");
    expect(h).toContain(">Đường dẫn<");
    expect(h).toContain(">Bản sao");
    expect(h).toContain("Tệp lớn hơn giới hạn sao chép");
    expect(h).toContain("Tệp không còn");
    expect(h).toContain("Thêm tệp…");
    expect(h).toContain("Chế độ thêm");
    expect(h).toMatch(/aria-label="Bản sao: anh\.png\. Chuyển sang giữ đường dẫn"/);
    expect(h).toMatch(/aria-label="Bỏ: bao-cao\.pdf"/);
  });
  it("vùng thả nhận Tab (để dán) nên có vai trò và tên truy cập, đủ hai ngôn ngữ", () => {
    expect(render("vi")).toMatch(/class="shelf-drop[^>]*tabindex="0" role="group" aria-label="Thả tệp vào đây để giữ tạm, hoặc bấm vào đây rồi nhấn Ctrl\+V"/i);
    expect(render("en")).toMatch(/class="shelf-drop[^>]*role="group" aria-label="Drop files here to hold them, or click here and press Ctrl\+V"/i);
  });
  it("tắt hiện dung lượng thì ẩn số byte; bản tiếng Anh", () => {
    const h = render("en", { showSize: false });
    expect(h).not.toContain("1.5 KB");
    expect(h).toContain("4 items");
    expect(h).toContain("Add files…");
  });
});

describe("dán vào kệ", () => {
  const out = { added: 1, fellBack: [], skipped: [], rejected: 0 };
  const spy = () => {
    const calls: unknown[] = [];
    return { calls, api: { add: async (p: string[], m?: string) => { calls.push(["add", p, m]); return out; }, paste: async (d: unknown, m?: string) => { calls.push(["paste", d, m]); return out; } } };
  };
  const f = (name: string, type = "") => new File([Uint8Array.from([1, 2])], name, { type });

  it("tệp có đường dẫn → thêm theo đường dẫn, không tạo thêm tệp chữ", async () => {
    const { api, calls } = spy();
    await pasteToShelf(api, { files: [f("a.txt")], text: "a.txt" }, (x) => `C:\\${x.name}`, "path");
    expect(calls).toEqual([["add", ["C:\\a.txt"], "path"]]);
  });
  it("chữ được ưu tiên hơn ảnh kết xuất kèm theo; chỉ có ảnh thì dán ảnh", async () => {
    const { api, calls } = spy();
    await pasteToShelf(api, { files: [f("image.png", "image/png")], text: "đoạn chữ" }, () => "", "copy");
    await pasteToShelf(api, { files: [f("image.png", "image/png")], text: "" }, () => "", "copy");
    expect(calls).toEqual([["paste", { text: "đoạn chữ" }, "copy"], ["paste", { image: Uint8Array.from([1, 2]) }, "copy"]]);
  });
  it("không có gì dán được → null, không gọi IPC", async () => {
    const { api, calls } = spy();
    expect(await pasteToShelf(api, { files: [f("x.bin")], text: "  " }, () => "", "path")).toBeNull();
    expect(calls).toEqual([]);
  });
});
