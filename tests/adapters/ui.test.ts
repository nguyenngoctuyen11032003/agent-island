import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdapterActionResult, AdapterStatusEx } from "../../src/adapters/adapter-ui-types";
import { listAdapters } from "../../src/adapters/registry";
import { AGENT_IDS } from "../../src/core/agent-types";
import { cssVars, ratio, resolveHex } from "../agents/css-tokens";
import dict from "../../src/renderer/i18n/adapters";
import { AdaptersSection, AdaptersSectionView, type AdaptersViewProps } from "../../src/renderer/adapters";
import { makeTa, taMaybe } from "../../src/renderer/adapters/i18n";
import { canUninstall, foundText, hookView, limitationText, primaryAction, resultView, sanitizeStatuses } from "../../src/renderer/adapters/model";

const ROOT = join(__dirname, "..", "..", "src", "renderer", "adapters");
const css = readFileSync(join(ROOT, "adapters.css"), "utf8");
const tsx = readdirSync(ROOT).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

const st = (over: Partial<AdapterStatusEx> & { id: AdapterStatusEx["id"] }): AdapterStatusEx => ({
  name: over.id, caps: { level: "hooks", permissions: true, usage: true, install: true }, found: true, version: "1.2.3", hooksInstalled: false, docsUrl: "https://example.com/docs", ...over,
});
const view = (p: Partial<AdaptersViewProps> = {}, lang: "vi" | "en" = "vi") =>
  renderToStaticMarkup(h(AdaptersSectionView, { lang, status: [], onInstall() {}, onUninstall() {}, onRefresh() {}, ...p }));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("i18n adapters", () => {
  it("vi và en cùng bộ khóa, không rỗng; mọi caps.limitation của adapter đều có bản dịch", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const [k, v] of Object.entries(dict.vi)) { expect(v.length, k).toBeGreaterThan(1); expect((dict.en as Record<string, string>)[k]!.length, k).toBeGreaterThan(1); }
    for (const a of listAdapters()) if (a.caps.limitation) { expect(taMaybe("vi", a.caps.limitation), a.id).not.toBeNull(); expect(taMaybe("en", a.caps.limitation), a.id).not.toBeNull(); }
    expect(taMaybe("vi", "adapters.khong_co")).toBeNull();
  });
  it("biến {name}/{version} được chèn, thiếu biến giữ nguyên", () => {
    expect(makeTa("vi")("foundVersion", { version: "2.1" })).toBe("Đã tìm thấy · phiên bản 2.1");
    expect(makeTa("en")("installAria")).toContain("{name}");
  });
});

describe("model (thuần)", () => {
  it("sanitizeStatuses: bỏ mục sai, đủ thứ tự AGENT_IDS, chặn liên kết không phải https, cắt chuỗi dài", () => {
    const out = sanitizeStatuses([
      { id: "gemini", name: "Gemini CLI", caps: { level: "hooks", permissions: false, usage: false, install: true, limitation: "adapters.limit_gemini" }, found: true, version: "0.3.1", hooksInstalled: true, docsUrl: "javascript:alert(1)" },
      { id: "claude", name: "x".repeat(500), caps: { level: "lạ" }, found: "có", hooksInstalled: "yes", docsUrl: "https://a.b/c" },
      { id: "zzz" }, null, 5, { id: "claude" },
    ])!;
    expect(out.map((s) => s.id)).toEqual(["claude", "gemini"]);
    expect(out[0]).toMatchObject({ caps: { level: "none", permissions: false, install: false }, found: null, hooksInstalled: false, docsUrl: "https://a.b/c" });
    expect(out[0]!.name.length).toBe(60);
    expect(out[1]!.docsUrl).toBeUndefined();
    expect(sanitizeStatuses("x")).toBeNull();
    expect(sanitizeStatuses(null)).toBeNull();
    expect(sanitizeStatuses([])).toEqual([]);
  });
  it("hook/hành động theo trạng thái", () => {
    const t = makeTa("vi");
    const off = st({ id: "gemini" }); const on = st({ id: "gemini", hooksInstalled: true }); const perm = st({ id: "claude", hooksInstalled: true, hookState: { permissions: true } });
    const old = st({ id: "gemini", hooksInstalled: true, hookState: { permissions: false, outdated: true } });
    const none = st({ id: "aider", caps: { level: "process", permissions: false, usage: false, install: false } });
    expect(hookView(off, t)).toMatchObject({ tone: "muted", text: "Chưa cài" });
    expect(hookView(on, t)).toMatchObject({ tone: "ok", text: "Đã cài" });
    expect(hookView(perm, t)!.text).toContain("duyệt quyền");
    expect(hookView(old, t)).toMatchObject({ tone: "warn", outdated: true });
    expect(hookView(none, t)).toBeNull();
    expect([off, on, old, none].map(primaryAction)).toEqual(["install", null, "reinstall", null]);
    expect([off, on, old, none].map(canUninstall)).toEqual([false, true, true, false]);
  });
  it("foundText: có/không/chưa rõ", () => {
    const t = makeTa("vi");
    expect(foundText(st({ id: "codex" }), t)).toBe("Đã tìm thấy · phiên bản 1.2.3");
    expect(foundText(st({ id: "codex", version: null }), t)).toBe("Đã tìm thấy");
    expect(foundText(st({ id: "codex", found: false, version: null }), t)).toBe("Chưa tìm thấy trên máy");
    expect(foundText(st({ id: "codex", found: null, version: null }), t)).toContain("Chưa rõ");
  });
  it("resultView: thành công/không đổi/cảnh báo/lỗi; mã ngắn được dịch; lỗi lạ không ném", () => {
    const t = makeTa("vi");
    const ok: AdapterActionResult = { ok: true, id: "gemini", changed: true, backup: "~/.gemini/settings.json.bak" };
    expect(resultView(ok, "install", "Gemini CLI", t)).toMatchObject({ kind: "ok" });
    expect(resultView(ok, "install", "Gemini CLI", t).lines.join("\n")).toContain("khởi động lại");
    expect(resultView({ ...ok, changed: false, backup: null }, "uninstall", "G", t).lines).toEqual(["Không có gì thay đổi cho G."]);
    expect(resultView({ ...ok, warning: "Thiếu Node" }, "install", "G", t).kind).toBe("warn");
    expect(resultView({ ok: false, id: "aider", changed: false, error: "unsupported" }, "install", "A", t).lines[0]).toContain("chưa có cách cài tự động");
    expect(resultView({ ok: false, id: "aider", changed: false, error: "Không thấy thư mục X" }, "install", "A", t).lines[0]).toContain("Không thấy thư mục X");
    expect(resultView(null, "install", "A", t).kind).toBe("error");
    expect(resultView({ ok: false } as never, "install", "A", t).kind).toBe("error");
  });
  it("limitationText: khóa lạ → null; khóa có → câu thường", () => {
    expect(limitationText("vi", st({ id: "aider", caps: { level: "process", permissions: false, usage: false, install: false, limitation: "adapters.limit_process" } }))).toContain("tiến trình");
    expect(limitationText("vi", st({ id: "aider", caps: { level: "process", permissions: false, usage: false, install: false, limitation: "adapters.khong_co" } }))).toBeNull();
    expect(limitationText("vi", st({ id: "claude" }))).toBeNull();
  });
});

describe("AdaptersSectionView (react-dom/server)", () => {
  const all: AdapterStatusEx[] = listAdapters().map((a) => st({ id: a.id, name: a.name, caps: a.caps, found: a.id === "claude" ? true : a.id === "cursor" ? false : null, version: a.id === "claude" ? "2.1.348" : null, docsUrl: a.docsUrl }));
  it("liệt kê đủ agent: tên, mức hỗ trợ, tìm thấy/phiên bản, hook, hạn chế bằng lời thường, liên kết tài liệu", () => {
    const html = view({ status: all });
    const tx = text(html);
    expect((html.match(/data-agent="/g) ?? []).length).toBe(AGENT_IDS.length); // mỗi agent MỘT hàng Row của trang Cài đặt
    expect((html.match(/class="srow/g) ?? []).length).toBeGreaterThanOrEqual(AGENT_IDS.length); // dùng Group/Row chuẩn, không thẻ riêng
    for (const a of listAdapters()) expect(tx).toContain(a.name);
    expect(tx).toContain("Đầy đủ (hook chính thức)");
    expect(tx).toContain("Chỉ theo dõi tiến trình");
    expect(tx).toContain("phiên bản 2.1.348");
    expect(tx).toContain("Chưa tìm thấy trên máy");
    expect(tx).toContain("Chưa rõ");
    expect(tx).toContain("Không biết đang làm gì"); // hạn chế mức process
    expect(tx).not.toMatch(/adapters\.limit_/); // không lộ khóa trần
    expect((html.match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length).toBe(AGENT_IDS.length);
  });
  it("nút Cài/Gỡ chỉ có cho agent cài được; aria-label nêu tên; mức process không có nút cài", () => {
    const html = view({ status: [st({ id: "gemini", name: "Gemini CLI" }), st({ id: "claude", name: "Claude Code", hooksInstalled: true }), st({ id: "aider", name: "Aider", caps: { level: "process", permissions: false, usage: false, install: false } })] });
    expect(html).toContain('aria-label="Cài hook cho Gemini CLI"');
    expect(html).not.toContain('aria-label="Gỡ hook của Gemini CLI"');
    expect(html).toContain('aria-label="Gỡ hook của Claude Code"');
    expect(html).not.toContain('aria-label="Cài hook cho Claude Code"');
    expect(html).not.toContain('aria-label="Cài hook cho Aider"');
    expect(html).not.toContain('aria-label="Gỡ hook của Aider"');
  });
  it("đang bận: nút khóa + aria-busy; xác nhận gỡ hai bước; làm mới có aria-busy", () => {
    const html = view({ status: [st({ id: "gemini", name: "G", hooksInstalled: true })], busy: { gemini: "uninstall" }, refreshing: true });
    expect(html).toContain("Đang gỡ…");
    expect(html.match(/<button[^>]*aria-busy="true"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-busy="true"/g)!.length).toBeGreaterThanOrEqual(2);
    expect(text(view({ status: [st({ id: "gemini", hooksInstalled: true })], confirming: "gemini" }))).toContain("Bấm lần nữa để gỡ");
  });
  it("công tắc theo dõi CHỈ có ở agent theo dõi tiến trình (cách duy nhất bật dò tiến trình); agent dùng hook không có công tắc", () => {
    const hookAgent = [st({ id: "gemini", name: "Gemini CLI" })];
    const procAgent = [st({ id: "aider", name: "Aider", caps: { level: "process", permissions: false, usage: false, install: false } })];
    expect(view({ status: procAgent, enabled: { aider: true } })).not.toContain("role=\"switch\""); // thiếu onToggle
    expect(view({ status: hookAgent, enabled: { gemini: false }, onToggle() {} })).not.toContain("role=\"switch\"");
    const html = view({ status: procAgent, enabled: { aider: false }, onToggle() {} });
    expect(html).toContain('role="switch"'); expect(html).toContain('aria-checked="false"'); expect(html).toContain('aria-label="Theo dõi Aider"');
  });
  it("trạng thái tải/lỗi/rỗng rõ ràng; lỗi từ agent dùng role=alert; kết quả dùng role=status/alert", () => {
    expect(view({ status: null })).toContain('role="status"');
    const err = view({ status: null, loadError: true });
    expect(err).toContain('role="alert"'); expect(text(err)).toContain("Không đọc được trạng thái các agent"); expect(text(err)).toContain("Thử lại");
    const withErr = view({ status: [st({ id: "gemini", error: "settings.json hỏng" })], notes: { gemini: { kind: "ok", lines: ["Đã cài"] } } });
    expect(withErr).toContain('class="adp-line adp-err" role="alert"'); expect(withErr).toContain('class="adp-line adp-note-ok" role="status"');
  });
  it("tiếng Anh; tên agent chứa HTML bị thoát ký tự", () => {
    expect(text(view({ status: [st({ id: "gemini" })] }, "en"))).toContain("Other agents");
    expect(view({ status: [st({ id: "gemini", name: '<img src=x onerror="alert(1)">' })] })).not.toContain("<img src=x");
  });
  it("AdaptersSection (nối IPC) dựng được khi thiếu cầu preload (không vỡ)", () => {
    expect(() => renderToStaticMarkup(h(AdaptersSection, { lang: "vi" }))).not.toThrow();
    expect(renderToStaticMarkup(h(AdaptersSection, { lang: "vi" }))).toContain('aria-label="Đang kiểm tra các agent…"'); // Skeleton, không spinner
  });
});

describe("adapters.css", () => {
  it("mọi lớp adp- dùng trong TSX đều có quy tắc CSS; selector luôn bắt đầu bằng .adp", () => {
    const used = new Set<string>();
    for (const m of tsx.matchAll(/["'`]([^"'`\n]*\badp-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(adp-[\w-]+)$/.exec(c.replace(/\$\{[^}]*\}/g, "")); if (mm) used.add(mm[1]!); }
    for (const l of ["hooks", "process", "none"]) used.add(`adp-level-${l}`);
    for (const k of ["ok", "warn", "muted"]) used.add(`adp-tone-${k}`);
    for (const k of ["ok", "warn", "error"]) used.add(`adp-note-${k}`);
    used.add("adp-line-muted");
    expect(used.size).toBeGreaterThan(12);
    const missing = [...used].filter((c) => !/(-|^adp-(tone|note|line))$/.test(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
    const tops = [...stripCss(css).matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith("."));
    expect(tops.length).toBeGreaterThan(12);
    expect(tops.filter((c) => !c.startsWith(".adp"))).toEqual([]);
  });
  for (const scheme of ["dark", "light"] as const) {
    it(`tương phản ≥ 4,5:1 cho chữ trạng thái trên nền thẻ của trang Cài đặt — --adp-* là bí danh token --ai-* (${scheme})`, () => {
      const vars = cssVars(css);
      const v = (n: string) => `var(--adp-${n})`;
      const pairs: Array<[string, string, string]> = [
        ["fg/bg", v("fg"), v("bg")], ["mut/bg", v("mut"), v("bg")], ["ok/bg", v("ok"), v("bg")], ["warn/bg", v("warn"), v("bg")], ["err/bg", v("err"), v("bg")], ["link/bg", v("link"), v("bg")],
      ];
      for (const [name, fg, bg] of pairs) expect(ratio(fg, bg, scheme, vars), name).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("không còn màu viết cứng (#hex / rgb()) trong CSS của vùng; công tắc/nút dùng Toggle và nút chuẩn của trang Cài đặt", () => {
    expect(stripCss(css)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(css).not.toContain(".adp-sw");
    expect(css).not.toContain(".adp-btn"); // nút do settings.css (.sc button) lo
    expect(resolveHex("var(--ai-bg)")).toBeTruthy();
    expect(tsx).toContain("Toggle");
    expect(tsx).toContain("Group");
  });
  it("tuân thủ: focus-visible cho liên kết, không hoạt ảnh/transition, không chữ gradient / kính mờ, màu qua token", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*(?:2px|var\(--ai-focus-width\)) solid/);
    expect(css).not.toMatch(/animation:|@keyframes|transition:|background-clip:\s*text|backdrop-filter/);
    expect(css).toMatch(/forced-colors/);
  });
});
