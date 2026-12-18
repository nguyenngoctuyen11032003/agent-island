import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import assistantI18n from "../../src/renderer/i18n/assistant";
import { collectEntries } from "../../src/renderer/settings-model";
import { AssistantCore } from "../../src/renderer/settings-tabs/assistant-core";
import { defaultPatch, effectiveProvider, hasStoredModel, mainDefault, migrateChoice, syncPatch, validCliPath } from "../../src/renderer/settings-tabs/assistant-data";
import { AssistantHotkeys, tab } from "../../src/renderer/settings-tabs/assistant";
import type { SettingsCtx } from "../../src/renderer/settings-tabs/ctx";
import { VoiceCore } from "../../src/renderer/settings-tabs/voice-core";
import { Group, Row } from "../../src/renderer/settings-ui";

const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

const base = { assistantProvider: "cli", assistantModel: "", assistantWithAgents: true, assistantDailyTokens: 0, assistantWeb: false, approveFromIsland: false, voiceQuality: "auto", voiceMic: "", voiceNoise: false, voiceGpu: false, voiceLang: "vi", speak: false, assistantHotkey: "Ctrl+Alt+G", liveHotkey: "", voiceHotkey: "Ctrl+Alt+W", modules: {}, features: {} };
const mk = (over: Record<string, unknown> = {}, lang: "vi" | "en" = "vi", ctxOver: Record<string, unknown> = {}) => ({
  s: { ...base, ...over }, d: { hasApiKey: false, hooks: { installed: false, codex: "off" } }, L: lang, vi: lang === "vi", busy: "", working: "…", cli: null, voice: null, tts: null, ttsTest: "", models: [], key: "",
  dv: () => "", dh: () => "", ts: (k: string) => k, pctOf: () => 0, set: async () => undefined, ...ctxOver,
}) as unknown as SettingsCtx;

const titles = (n: ReactNode, page = "assistant") => collectEntries(n as never, page, { Row, Group });
/** Mọi nhãn Row/h3/h4 theo thứ tự vẽ (đi sâu vào phần tử thường, không mở thành phần hàm). */
function order(node: ReactNode): string[] {
  const out: string[] = [];
  const walk = (n: ReactNode) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isValidElement(n)) return;
    const p = n.props as { title?: string; children?: ReactNode; className?: string };
    if (n.type === Group) { out.push(`## ${p.title}`); walk(p.children); return; }
    if (n.type === Row) { if (p.title) out.push(p.title); return; }
    if (n.type === "h4") { out.push(`# ${String(p.children)}`); return; }
    if (typeof n.type === "function") return;
    walk(p.children);
  };
  walk(node);
  return out;
}

describe("Group Kết nối & model: một hàng Nhà cung cấp, một hàng Model", () => {
  const rows = order(AssistantCore(mk()));
  // Trang còn hai nhóm của Chế độ làm việc (h-agent) nằm SAU nhóm Kết nối & model; các kiểm tra "đúng một hàng" áp cho riêng nhóm đầu.
  const next = rows.findIndex((r, i) => i > 0 && r.startsWith("## "));
  const conn = rows.slice(0, next < 0 ? rows.length : next);
  it("nhóm đầu: đúng một hàng Nhà cung cấp, một hàng Model mặc định, không còn hàng Claude CLI/Model cũ; sau đó là hai nhóm Chế độ làm việc", () => {
    expect(rows.filter((r) => r.startsWith("## "))).toEqual(["## Kết nối & model", "## Chế độ làm việc (trợ lý làm việc thật trên máy)", "## Dùng khóa API cho điều khiển máy (tính phí)"]);
    expect(conn.filter((r) => r === "Nhà cung cấp")).toHaveLength(1);
    expect(conn.filter((r) => /^Model/.test(r))).toEqual(["Model mặc định"]);
    expect(rows.filter((r) => r === "Nhà cung cấp")).toHaveLength(1); // hàng của Chế độ làm việc mang tên khác, không trùng
    expect(rows).not.toContain("Claude CLI");
    expect(rows).not.toContain("Trạng thái");
    expect(rows).toContain("Bật Chế độ làm việc");
  });
  it("gom đủ: cách kết nối (chỉ Claude), tra web, token/ngày, timeout, hộp thư, quyền hạn CLI, xóa lịch sử", () => {
    for (const r of ["Cách kết nối Claude", "Cho phép tra web (chỉ đọc)", "Giới hạn token / ngày", "Thời gian chờ tối đa", "Cho phép đưa tin hộp thư vào ngữ cảnh", "Quyền hạn thực sự của CLI", "Xóa lịch sử trò chuyện"]) expect(rows, r).toContain(r);
    expect(assistantI18n.vi.s_modeDesc).toContain("Chỉ áp cho Claude");
    expect(assistantI18n.en.s_modeDesc).toContain("Claude only");
  });
  it("hàng API key chỉ có khi kết nối bằng API; hàng tìm kiếm được (collectEntries)", () => {
    expect(rows).not.toContain("API key");
    expect(order(AssistantCore(mk({ assistantProvider: "api" })))).toContain("API key");
    const e = titles(AssistantCore(mk())).map((x) => x.label);
    expect(e).toEqual(expect.arrayContaining(["Nhà cung cấp", "Model mặc định", "Thời gian chờ tối đa", "Xóa lịch sử trò chuyện"]));
    expect(new Set(e).size).toBe(e.length); // tiêu đề duy nhất: neo tìm kiếm không đánh số
  });
  it("tiếng Anh cũng đủ hàng", () => {
    const en = order(AssistantCore(mk({}, "en")));
    expect(en).toContain("## Connection & models");
    expect(en).toContain("Default model");
  });
});

describe("Group Giọng nói: Nghe → Nói → Nâng cao", () => {
  const rows = order(VoiceCore(mk()));
  it("một Group, ba tiêu đề phụ theo thứ tự", () => {
    expect(rows.filter((r) => r.startsWith("## "))).toEqual(["## Giọng nói"]);
    expect(rows.filter((r) => r.startsWith("# "))).toEqual(["# Nghe", "# Nói", "# Nâng cao"]);
  });
  it("mỗi hàng nằm đúng phần", () => {
    const at = (t: string) => rows.indexOf(t);
    const [nghe, noi, nc] = ["# Nghe", "# Nói", "# Nâng cao"].map(at);
    for (const t of ["Nhận dạng giọng nói", "Micro", "Lọc tiếng ồn", "Thử mic", "Ngôn ngữ nói"]) expect(at(t), t).toBeGreaterThan(nghe!), expect(at(t), t).toBeLessThan(noi!);
    for (const t of ["Giọng đọc tiếng Việt (offline)", "Đọc to câu trả lời", "Nói chen ngang"]) expect(at(t), t).toBeGreaterThan(noi!), expect(at(t), t).toBeLessThan(nc!);
    expect(at("Chất lượng nhận dạng")).toBeGreaterThan(nc!);
  });
  it("tiêu đề hàng duy nhất (không còn hai hàng 'Trạng thái')", () => {
    const e = titles(VoiceCore(mk())).map((x) => x.label);
    expect(new Set(e).size).toBe(e.length);
    expect(e).not.toContain("Trạng thái");
  });
  it("Nói chen ngang: bật khi chưa đặt, tắt khi bargeIn=false (công tắc nối đúng khóa)", () => {
    const row = (s: Record<string, unknown>) => collectRowChild(VoiceCore(mk(s)), "Nói chen ngang");
    expect(row({}).props.on).toBe(true);
    expect(row({ bargeIn: false }).props.on).toBe(false);
  });
  it("GPU và Gỡ chỉ hiện khi có (không nút giả)", () => {
    expect(rows).not.toContain("Tăng tốc bằng GPU NVIDIA");
    expect(rows).not.toContain("Gỡ nhận dạng giọng nói");
    const ready = order(VoiceCore(mk({}, "vi", { voice: { ready: true, installing: false, gpu: { nvidia: true, installed: false, failed: false } } })));
    expect(ready).toContain("Tăng tốc bằng GPU NVIDIA");
    expect(ready).toContain("Gỡ nhận dạng giọng nói");
  });
});

/** Tìm phần tử con (công tắc) đầu tiên của Row có tiêu đề `title`. */
function collectRowChild(node: ReactNode, title: string): { props: Record<string, unknown> } {
  let found: unknown;
  const walk = (n: ReactNode) => {
    if (found || Array.isArray(n) && (n.forEach(walk), true) || !isValidElement(n)) return;
    const p = n.props as { title?: string; children?: ReactNode };
    if (n.type === Row && p.title === title) { found = p.children; return; }
    if (typeof n.type !== "function" || n.type === Group) walk(p.children);
  };
  walk(node);
  return found as { props: Record<string, unknown> };
}

describe("Group Phím tắt trợ lý: chỉ liên kết, không nhân đôi cài đặt phím", () => {
  it("một hàng liên kết; không có ô nhập phím; hiện phím đang đặt", () => {
    const t = titles(AssistantHotkeys(mk()), "assistant");
    expect(t.map((x) => x.label)).toEqual(["Phím mở trợ lý và nói"]);
    const src = read("src/renderer/settings-tabs/assistant.tsx");
    expect(src).not.toContain("HotkeyInput");
    expect(src).toContain('invoke("app:settings", "#hotkeys")');
  });
  it("module Trợ lý tắt → hàng thông báo + nút bật; bật thì không có", () => {
    expect(titles(AssistantHotkeys(mk({ modules: { assistant: false } }))).map((x) => x.label)).toContain("Module Trợ lý đang tắt");
    expect(titles(AssistantHotkeys(mk({ modules: { assistant: true } }))).map((x) => x.label)).not.toContain("Module Trợ lý đang tắt");
  });
  it("tab có index để tìm kiếm thấy hàng", () => {
    expect(tab.id).toBe("assistant");
    expect(typeof tab.index).toBe("function");
  });
});

describe("Model mặc định: một nguồn sự thật (assistant-data)", () => {
  const s = (assistantModel: string, a: Record<string, unknown> = {}) => ({ assistantModel, features: { assistant: a } });
  it("mainDefault: model Claude cũ (assistantModel) là mặc định khi models.claude trống", () => {
    expect(mainDefault(s("sonnet"))).toEqual({ provider: "claude", id: "sonnet" });
    expect(mainDefault(s("sonnet", { models: { claude: "opus", codex: "" } }))).toEqual({ provider: "claude", id: "opus" });
    expect(mainDefault(s("", { provider: "codex", models: { claude: "", codex: "gpt-x" } }))).toEqual({ provider: "codex", id: "gpt-x" });
    expect(mainDefault({ assistantModel: "", features: {} })).toEqual({ provider: "claude", id: "" });
  });
  it("defaultPatch: chọn Claude ghi cả features và assistantModel; Codex không đụng assistantModel; auto không ghi", () => {
    expect(defaultPatch("auto", s(""))).toBeNull();
    expect(defaultPatch({ provider: "claude", id: "haiku" }, s("", { models: { claude: "", codex: "c" } }))).toEqual({ features: { assistant: { provider: "claude", models: { claude: "haiku", codex: "c" } } }, assistantModel: "haiku" });
    const cx = defaultPatch({ provider: "codex", id: "gpt" }, s("opus", { models: { claude: "opus", codex: "" } }))!;
    expect(cx).toEqual({ features: { assistant: { provider: "codex", models: { claude: "opus", codex: "gpt" } } } });
    expect("assistantModel" in cx).toBe(false);
  });
  it("syncPatch: khớp thì không ghi; lệch (khung chat đổi localStorage) thì vá cho khớp", () => {
    const ok = s("haiku", { provider: "claude", models: { claude: "haiku", codex: "" } });
    expect(syncPatch({ provider: "claude", id: "haiku" }, ok)).toBeNull();
    expect(syncPatch("auto", ok)).toBeNull();
    expect(syncPatch({ provider: "claude", id: "opus" }, ok)).not.toBeNull();
    expect(syncPatch({ provider: "codex", id: "g" }, ok)).not.toBeNull();
    // assistantModel lệch với models.claude cũng được vá
    expect(syncPatch({ provider: "claude", id: "haiku" }, s("opus", { provider: "claude", models: { claude: "haiku", codex: "" } }))).toEqual({ features: { assistant: { provider: "claude", models: { claude: "haiku", codex: "" } } }, assistantModel: "haiku" });
    // sau khi vá thì khớp (không vòng lặp ghi)
    const p = defaultPatch({ provider: "claude", id: "opus" }, ok)!;
    expect(syncPatch({ provider: "claude", id: "opus" }, { assistantModel: String(p.assistantModel), features: p.features as never })).toBeNull();
  });
  it("migrateChoice: chỉ di trú khi localStorage chưa có model và main có model cụ thể", () => {
    expect(migrateChoice(null, s("sonnet"))).toEqual({ provider: "claude", id: "sonnet" });
    expect(migrateChoice(null, s(""))).toBeNull();
    expect(migrateChoice(JSON.stringify({ model: "auto" }), s("sonnet"))).toBeNull(); // người dùng đã chọn Tự động
    expect(migrateChoice("{hỏng", s("sonnet"))).toEqual({ provider: "claude", id: "sonnet" });
    expect(hasStoredModel(JSON.stringify({ model: { provider: "claude", id: "x" } }))).toBe(true);
    expect(hasStoredModel(JSON.stringify({ auto: true }))).toBe(false);
  });
  it("effectiveProvider: theo model đã chọn; Tự động thì theo provider mặc định ở main", () => {
    expect(effectiveProvider({ provider: "codex", id: "x" }, { features: {} })).toBe("codex");
    expect(effectiveProvider("auto", { features: { assistant: { provider: "codex" } } })).toBe("codex");
    expect(effectiveProvider("auto", { features: {} })).toBe("claude");
  });
});

describe("đường dẫn CLI", () => {
  it("rỗng (tự tìm) hoặc tuyệt đối; từ chối tương đối, ký tự nguy hiểm", () => {
    expect(validCliPath("")).toBe(true);
    expect(validCliPath("  ")).toBe(true);
    expect(validCliPath("C:\\Users\\a\\claude.exe")).toBe(true);
    expect(validCliPath("C:/x/codex.exe")).toBe(true);
    expect(validCliPath("/usr/bin/codex")).toBe(true);
    expect(validCliPath("claude")).toBe(false);
    expect(validCliPath("..\\claude.exe")).toBe(false);
    expect(validCliPath('C:\\a"b.exe')).toBe(false);
    expect(validCliPath("C:\\a|b.exe")).toBe(false);
  });
});

describe("CSS và i18n của trang", () => {
  const css = read("src/renderer/settings-tabs/assistant-settings.css");
  it("CSS chỉ dùng token: không màu hex/rgb cứng, lớp tiền tố asx-", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    for (const m of css.matchAll(/^([^\s@/}][^{]*)\{/gm)) for (const sel of m[1]!.split(",")) expect(sel, sel).toMatch(/asx-|asp-safe/);
  });
  it("chuỗi mới có đủ vi + en", () => {
    for (const k of Object.keys(assistantI18n.vi)) expect(assistantI18n.en[k as keyof typeof assistantI18n.en], k).toBeTruthy();
    expect(Object.keys(assistantI18n.en).sort()).toEqual(Object.keys(assistantI18n.vi).sort());
  });
  it("mọi nút chỉ-icon trong trang có aria-label (ghim model)", () => {
    expect(read("src/renderer/settings-tabs/assistant-core.tsx")).toMatch(/aria-label=\{`\$\{t\("models\.unpin"\)\}/);
  });
});
