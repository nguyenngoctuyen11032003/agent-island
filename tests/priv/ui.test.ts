import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_PRIV_SETTINGS } from "../../src/core/m10-types";
import { CONN_ROW_SLUGS, describeConnections, type ConnSettingsSnapshot } from "../../src/core/priv-connections";
import type { PrivDataItemX } from "../../src/core/priv-data";
import { DATA_SOURCE_IDS, describeSources } from "../../src/core/priv-sources";
import { DEFAULTS } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { PrivacyCenterView, type PrivacyViewProps } from "../../src/renderer/priv";
import { createPrivApi, parseConnections, parseExport, parseItems, parseSnapshot, parseWipe } from "../../src/renderer/priv/api";
import { dict, makeTp } from "../../src/renderer/priv/i18n";
import { KIND_KEYS, confirmMatches, exportErrKey, formatBytes, keepKey, normalizeConfirm, wipeErrKey } from "../../src/renderer/priv/model";

const snap = (): ConnSettingsSnapshot & { features: Record<string, Record<string, unknown>> } => ({
  modules: { ...DEFAULTS.modules }, assistantProvider: DEFAULTS.assistantProvider, approveFromIsland: DEFAULTS.approveFromIsland,
  features: structuredClone(loadFeatures(undefined)) as Record<string, Record<string, unknown>>,
});
const ITEMS: PrivDataItemX[] = [
  { kind: "settings", path: "~/.agent-island/config.json", bytes: 2048, secret: false, action: "delete", exportable: true },
  { kind: "secrets", path: "~/.agent-island/secrets.json", bytes: 300, secret: true, action: "delete", exportable: false },
  { kind: "plugins", path: "~/.agent-island/hook.js", bytes: 900, secret: false, action: "keep", exportable: false, note: "keep_hook" },
  { kind: "other", path: "~/Documents/AgentIsland-Notes", bytes: 0, secret: false, action: "elsewhere", note: "ext_notes" },
];
const ok = <T,>(data: T) => ({ state: "ok" as const, data });
const noop = () => undefined;
const props = (over: Partial<PrivacyViewProps> = {}, vi = true): PrivacyViewProps => ({
  t: makeTp(vi), settings: { ...DEFAULT_PRIV_SETTINGS }, onSettings: noop,
  conns: ok(describeConnections(snap())), items: ok(ITEMS.slice(0, 3)), sources: ok(describeSources(snap())),
  exp: { state: "idle" }, wipe: { phase: "closed", preview: ok(ITEMS), typed: "", result: null, locked: false },
  onGoto: noop, onRefresh: noop, onExport: noop, onWipeOpen: noop,
  wipeHandlers: { onTyped: noop, onNext: noop, onBack: noop, onCancel: noop, onConfirm: noop, onRetry: noop }, ...over,
});
const html = (p: PrivacyViewProps) => renderToStaticMarkup(createElement(PrivacyCenterView, p));

describe("i18n: đủ khóa cho mọi thứ lõi phát ra (vi và en)", () => {
  const has = (k: string) => { expect(dict.vi, `thiếu vi.${k}`).toHaveProperty(k); expect(dict.en, `thiếu en.${k}`).toHaveProperty(k); };
  it("mọi dòng kết nối có tên, lý do, dữ liệu gửi ra", () => {
    for (const s of CONN_ROW_SLUGS) { has(`conn_${s}`); has(`conn_${s}_p`); has(`conn_${s}_s`); }
    // bật hết để dòng nào cũng được phát ra
    const s = snap();
    for (const c of describeConnections(s, { icalHosts: ["cal.example.org"], caldavHosts: ["x.example.org"], calendarAccounts: ["google", "graph", "caldav"] })) { has(c.label); has(c.purpose); has(c.sends); }
  });
  it("mọi nguồn dữ liệu (cả biến thể) có đủ câu 'đọc gì/lưu đâu/bao lâu'", () => {
    const variants: Array<(s: ReturnType<typeof snap>) => void> = [
      () => undefined,
      (s) => { s.features.inbox!.persist = true; s.features.clip!.persist = true; s.features.shelf!.mode = "copy"; (s.features.agents as Record<string, unknown>).decisionLog = { enabled: false }; s.features.lnc!.frecency = false; },
      (s) => { s.features.shelf!.autoCleanMinutes = 0; s.features.lnc!.frecency = true; },
    ];
    const seen = new Set<string>();
    for (const v of variants) {
      const s = snap(); v(s);
      for (const x of describeSources(s)) {
        has(`src_${x.id}`); has(`src_${x.id}_r`); has(x.variant ? `src_${x.id}_w_${x.variant}` : `src_${x.id}_w`); has(keepKey(x.keep.kind, x.keep.max != null));
        seen.add(x.id);
      }
    }
    expect([...seen].sort()).toEqual([...DATA_SOURCE_IDS].sort());
  });
  it("loại dữ liệu, ghi chú mục, lỗi xuất/xóa, tên trang đều có chuỗi", () => {
    for (const k of Object.values(KIND_KEYS)) has(k);
    for (const n of ["keep_hook", "symlink", "ext_notes", "ext_notes_export", "ext_shots", "ext_downloads", "ext_claude", "ext_codex"]) has(`note_${n}`);
    for (const e of ["bad-path", "not-absolute", "dotdot", "not-a-directory", "dest-inside-data", "mkdir-failed", "write-failed", "exists", "busy", "bad-arg", "zzz"]) has(exportErrKey(e));
    for (const e of ["confirm-required", "busy", "partial", undefined, "x"]) has(wipeErrKey(e));
    for (const p of ["updates", "calendar", "tools", "peeks", "assistant", "live", "agents", "advanced", "voice", "general", "notify", "inbox", "profiles", "privacy"]) has(`page_${p}`);
  });
  it("mọi khóa t(...) viết thẳng trong mã giao diện đều tồn tại", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const dir = resolve(__dirname, "../../src/renderer/priv");
    const used = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !/^i18n/.test(n))) for (const m of readFileSync(resolve(dir, f), "utf8").matchAll(/\bt\("([A-Za-z0-9_]+)"/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(30);
    for (const k of used) expect(dict.vi, `t("${k}") không có trong từ điển`).toHaveProperty(k);
  });
});

describe("PrivacyCenterView", () => {
  it("hiện đủ ba phần, kết nối ra ngoài, nút xuất/xóa, cài đặt (vi)", () => {
    const h = html(props());
    for (const s of ["Island đang kết nối tới đâu", "Dữ liệu trên máy bạn", "Từng nguồn dữ liệu", "Cài đặt riêng tư", "Xuất dữ liệu", "Xóa toàn bộ dữ liệu của tôi", "Kiểm tra cập nhật", "github.com"]) expect(h, s).toContain(s);
    expect(h).toContain("Hiện không có kết nối ra ngoài nào đang bật");
  });
  it("(en) cùng cấu trúc bằng tiếng Anh", () => {
    const h = html(props({}, false));
    for (const s of ["Where Island connects", "Data on this PC", "Export data", "Delete all my data", "Update check", "Privacy settings"]) expect(h, s).toContain(s);
    expect(h).not.toContain("Island đang kết nối");
  });
  it("trạng thái luôn có CHỮ + biểu tượng, không chỉ màu; dòng theo yêu cầu ghi rõ 'chỉ khi bạn bấm'", () => {
    const h = html(props());
    expect(h).toContain("Đang bật"); expect(h).toContain("Tắt"); expect(h).toContain("Chỉ khi bạn bấm"); 
    expect(h).toMatch(/ai-chip[^>]*>[\s\S]{0,400}?Đang bật/);
  });
  it("nút 'mở cài đặt' có tên truy cập riêng cho từng trang; ẩn khi không có onGoto", () => {
    expect(html(props())).toMatch(/aria-label="Mở trang cài đặt: Cập nhật"/);
    expect(html(props({ onGoto: undefined }))).not.toContain("Mở trang cài đặt");
  });
  it("đang tải / lỗi hiện chữ, không vỡ", () => {
    const h = html(props({ conns: { state: "loading" }, items: { state: "error" }, sources: { state: "error" } }));
    expect(h).toContain("Đang tải"); expect(h).toContain("Không tải được");
    expect(() => html(props({ items: ok([]) }))).not.toThrow();
    expect(html(props({ items: ok([]) }))).toContain("Chưa có dữ liệu nào");
  });
  it("kiểm kê: bí mật được dán nhãn, không xuất; không in ra giá trị nào ngoài đường dẫn rút gọn", () => {
    const h = html(props({ items: ok(ITEMS.slice(0, 3)) }));
    expect(h).toContain("~/.agent-island/secrets.json"); expect(h).toContain("Bí mật"); expect(h).toContain("Không xuất"); expect(h).toContain("Được giữ khi xóa");
    expect(h).not.toMatch(/C:\\Users|\/home\//);
  });
  it("kết quả xuất: thành công, hủy, lỗi có lời giải thích", () => {
    expect(html(props({ exp: { state: "done", result: { ok: true, dir: "~/Docs/agent-island-export-1", files: 4, bytes: 4096 } } }))).toContain("Đã xuất 4 tệp");
    expect(html(props({ exp: { state: "cancelled" } }))).toContain("Đã hủy");
    expect(html(props({ exp: { state: "done", result: { ok: false, error: "dest-inside-data" } } }))).toContain("Không thể xuất vào chính thư mục dữ liệu");
    expect(html(props({ exp: { state: "running" } }))).toContain('aria-busy="true"');
  });
  it("điều khiển cài đặt có tên truy cập; OTP tối đa 30 phút", () => {
    const h = html(props());
    expect(h).toContain('aria-label="Số phút giữ mã xác thực, từ 1 đến 30"'); expect(h).toContain('max="30"'); expect(h).toContain('role="switch"');
  });
  it("đã xóa xong thì khóa nút xóa", () => {
    const h = html(props({ wipe: { phase: "closed", preview: ok(ITEMS), typed: "", result: { ok: true, removed: 3, bytes: 1, restart: true }, locked: true } }));
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Xóa toàn bộ dữ liệu của tôi/);
  });
  it("không nhúng màu/kích thước cứng trong mã giao diện (style nội dòng)", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const dir = resolve(__dirname, "../../src/renderer/priv");
    for (const f of readdirSync(dir).filter((n) => /\.tsx$/.test(n))) {
      const src = readFileSync(resolve(dir, f), "utf8");
      expect(src, f).not.toMatch(/style=\{\{/); expect(src, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b/); expect(src, f).not.toMatch(/\d\s?px/);
    }
    const css = readFileSync(resolve(__dirname, "../../src/renderer/styles/priv.css"), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).not.toMatch(/font-size:\s*\d+px/);
    for (const sel of css.matchAll(/^\.([a-z0-9-]+)/gm)) expect(sel[1]!.startsWith("prv-"), sel[1]).toBe(true);
  });
});

describe("hộp thoại xóa hai bước", () => {
  const dlg = (phase: "review" | "confirm" | "running" | "done", over: Partial<PrivacyViewProps["wipe"]> = {}, vi = true) =>
    html(props({ wipe: { phase, preview: ok(ITEMS), typed: "", result: null, locked: false, ...over } }, vi));
  it("bước 1: liệt kê sẽ xóa/được giữ/ở nơi khác, nói rõ không hoàn tác & không đụng tệp ở nơi khác; nút mặc định là Hủy", () => {
    const h = dlg("review");
    expect(h).toContain('role="dialog"'); expect(h).toContain("Bước 1 trên 2");
    expect(h).toContain("~/.agent-island/secrets.json"); expect(h).toContain("Được giữ lại trong thư mục dữ liệu"); expect(h).toContain("Tệp của bạn ở nơi khác: không bị xóa");
    expect(h).toContain("~/Documents/AgentIsland-Notes"); expect(h).toContain("Island không đụng tới các nơi này");
    expect(h).toMatch(/data-autofocus[^>]*>[\s\S]{0,80}Hủy/);
    expect(h).not.toContain("Xóa vĩnh viễn");
  });
  it("bước 2: cảnh báo không hoàn tác, ô gõ có nhãn, nút xóa bị khóa tới khi gõ đúng", () => {
    const locked = dlg("confirm");
    expect(locked).toContain("Bước 2 trên 2"); expect(locked).toContain("không thể hoàn tác"); expect(locked).toContain('aria-label="Ô xác nhận xóa: gõ XÓA"');
    expect(locked).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Xóa vĩnh viễn/);
    const unlocked = dlg("confirm", { typed: "xoa" });
    expect(unlocked).not.toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]{0,200}Xóa vĩnh viễn/);
  });
  it("kết quả: thành công, một phần, lỗi", () => {
    expect(dlg("done", { result: { ok: true, removed: 7, bytes: 10, restart: true } })).toContain("Đã xóa 7 mục");
    expect(dlg("done", { result: { ok: false, removed: 2, bytes: 1, restart: true, error: "partial" } })).toContain("Chưa xóa hết");
    expect(dlg("done", { result: { ok: false, removed: 0, bytes: 0, restart: false, error: "bad-data-dir" } })).toContain("Chưa có gì bị xóa");
  });
  it("en: ô xác nhận là DELETE", () => { expect(dlg("confirm", {}, false)).toContain('aria-label="Delete confirmation field: type DELETE"'); });
});

describe("model", () => {
  it("ô xác nhận: không phân biệt hoa thường/dấu; từ khác thì không", () => {
    for (const ok of ["XÓA", "xóa", " Xoa ", "XOA", "xo\u0301a"]) expect(confirmMatches(ok, "XÓA"), ok).toBe(true);
    for (const bad of ["", "X", "XOAA", "XÓA XÓA", "delete", "XÓ"]) expect(confirmMatches(bad, "XÓA"), bad).toBe(false);
    expect(confirmMatches("delete", "DELETE")).toBe(true);
    expect(confirmMatches("anything", "")).toBe(false);
    expect(normalizeConfirm(undefined as never)).toBe("");
  });
  it("formatBytes", () => {
    const t = makeTp(true);
    expect(formatBytes(0, t)).toBe("0 B"); expect(formatBytes(2048, t)).toBe("2.0 KB"); expect(formatBytes(5 * 1024 * 1024, t)).toBe("5.0 MB"); expect(formatBytes(NaN, t)).toBe("0 B"); expect(formatBytes(-5, t)).toBe("0 B");
  });
});

describe("api: kiểm tra dạng dữ liệu và gọi kênh đúng", () => {
  it("parse bỏ mục hỏng, cắt chuỗi quá dài, không tin kiểu lạ", () => {
    expect(parseConnections("x")).toEqual([]);
    expect(parseConnections([null, 5, { label: "" }, { label: "conn_update", direction: "zzz" }, { label: "conn_update", direction: "out", hosts: ["a.com", 5], enabled: true }])).toHaveLength(1);
    expect(parseConnections([{ label: "conn_update", direction: "out", hosts: ["a.com", 5], enabled: 1 }])[0]).toMatchObject({ hosts: ["a.com"], enabled: false });
    expect(parseItems([{ path: "", bytes: 1 }, { path: "~/a", bytes: -3, kind: "other", secret: "yes", action: "boom" }])).toEqual([{ kind: "other", path: "~/a", bytes: 0, secret: false }]);
    expect(parseExport({ ok: "true", error: 5 })).toEqual({ ok: false });
    expect(parseWipe(null)).toEqual({ ok: false, removed: 0, bytes: 0, restart: false });
    expect(parseSnapshot({})).toBeNull();
    expect(parseSnapshot({ settings: { modules: { a: true, b: "x" }, features: { priv: {} }, googleClientSecret: "FAKE" } })).toEqual({ modules: { a: true }, features: { priv: {} } });
  });
  it("wipe luôn gửi {confirm:true}; exportData không dir thì không gửi dir; chỉ dùng đúng kênh", async () => {
    const calls: Array<[string, unknown[]]> = [];
    const priv = async (name: string, ...a: unknown[]) => { calls.push([name, a]); return name === "wipe" ? { ok: true, removed: 1, bytes: 2, restart: true } : name === "exportData" ? { ok: true, files: 1, bytes: 2, dir: "d" } : []; };
    const api = createPrivApi(priv, async () => ({ settings: { modules: {}, features: {} } }));
    await api.connections(); await api.inventory(); await api.wipePreview(); await api.exportData(); await api.wipe();
    expect(calls.map((c) => c[0])).toEqual(["connections", "dataInventory", "wipePreview", "exportData", "wipe"]);
    expect(calls[3]![1]).toEqual([{}]); expect(calls[4]![1]).toEqual([{ confirm: true }]);
    expect(await api.snapshot()).toEqual({ modules: {}, features: {} });
  });
  it("thiếu cầu hoặc lỗi: reject (giao diện hiện lỗi + Thử lại), snapshot lỗi → null", async () => {
    const api = createPrivApi(() => Promise.reject(new Error("x")), () => Promise.reject(new Error("y")));
    await expect(api.connections()).rejects.toThrow(); expect(await api.snapshot()).toBeNull();
  });
});
