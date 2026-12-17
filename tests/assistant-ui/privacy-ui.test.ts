import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { composeOutgoing, type OutgoingPreviewResult } from "../../src/core/prompt-guard";
import { ErrorSteps } from "../../src/renderer/assistant/ErrorSteps";
import { errorSteps } from "../../src/renderer/assistant/errors";
import { SafetyPanel } from "../../src/renderer/assistant/SafetyPanel";
import { OutgoingView } from "../../src/renderer/assistant/OutgoingRow";
import { DEFAULT_CTX, fmtChars, groupOf, includedGroups, maskedCount, parsePreview, toChoice, toggleId } from "../../src/renderer/assistant/outgoing-model";
import { DEFAULT_PREFS, parsePrefs } from "../../src/renderer/assistant/prefs";
import assistantI18n from "../../src/renderer/i18n/assistant";
import { LangContext } from "../../src/renderer/i18n";

const inLang = (lang: "vi" | "en", el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, el));
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const composed = composeOutgoing({
  question: "Mã OTP 482913, agent của tôi đang làm gì?",
  past: [{ role: "user", content: "x" }],
  agents: { text: '<untrusted_data kind="agent_status">\n- demo\n</untrusted_data>', wrapped: true },
  calendar: { text: "", relevant: false },
  inbox: { optIn: true, items: [{ id: "m1", label: "Thư A", text: "BODY-RIENG-TU", selected: false }] },
});
const data: OutgoingPreviewResult = {
  items: composed.items, total: composed.total,
  sources: [
    { id: "agents", available: true, on: true }, { id: "calendar", available: true, on: true, relevant: false },
    { id: "inbox", available: true, on: false, items: [{ id: "m1", label: "Thư A", selected: false }, { id: "otp", label: "Mã OTP", selected: false, sensitive: true }] },
  ],
};
const view = (lang: "vi" | "en", open: boolean, d = data) => inLang(lang, h(OutgoingView, { data: d, ctx: DEFAULT_CTX, onCtx: () => undefined, inboxPick: [], onInboxPick: () => undefined, open, onOpen: () => undefined }));

describe("hàng 'Sẽ gửi' (giao diện)", () => {
  it("thu gọn: nút có aria-expanded=false, liệt kê nguồn đang gửi và số chỗ đã che", () => {
    const html = view("vi", false);
    expect(html).toContain('aria-expanded="false"');
    const t = plain(html);
    expect(t).toContain("Sẽ gửi:");
    expect(t).toContain("Câu hỏi của bạn · Trạng thái các agent");
    expect(t).not.toContain("Lịch sắp tới");        // lịch không liên quan → không gửi
    expect(t).toContain("Đã che 1 chỗ nhạy cảm");
    expect(html).not.toContain("asp-body");
  });
  it("mở rộng: công tắc từng nguồn có nhãn, lý do nguồn bị loại, mã bị che hiển thị theo loại, tổng ký tự", () => {
    const html = view("vi", true);
    const t = plain(html);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('aria-label="Gửi kèm: Trạng thái các agent"');
    expect(t).toContain("Chỉ kèm khi câu hỏi nhắc tới lịch");
    expect(t).toContain("mã OTP ×1");
    expect(t).toMatch(/Tổng cộng \d+ ký tự/);
    // Nội dung sẽ gửi đã che: số OTP không xuất hiện trong HTML.
    expect(html).not.toContain("482913");
    expect(html).toContain("[đã che: OTP]");
  });
  it("hộp thư: tiêu đề + lời giải thích mặc định không gửi; mục chưa chọn; tin nhạy cảm bị khóa", () => {
    const html = view("vi", true);
    expect(plain(html)).toContain("Mặc định không gửi");
    expect(html).toContain("Thư A");
    expect(html).not.toContain("BODY-RIENG-TU");     // nội dung thư không bao giờ nằm trong preview khi chưa chọn
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
    expect(plain(html)).toContain("Tin nhạy cảm: không bao giờ gửi");
  });
  it("hộp thư chưa bật (nguồn không available) → không có mục hộp thư nào trên giao diện", () => {
    const d: OutgoingPreviewResult = { ...data, sources: data.sources.map((s) => (s.id === "inbox" ? { id: "inbox", available: false, on: false } : s)) };
    expect(view("vi", true, d)).not.toContain("Tin riêng tư từ hộp thư");
  });
  it("tiếng Anh", () => {
    const t = plain(view("en", true));
    expect(t).toContain("Will send:");
    expect(t).toContain("Your question");
    expect(t).toContain("Never sent by default");
  });
});

describe("mô hình dữ liệu của hàng 'Sẽ gửi'", () => {
  it("parsePreview nhận dữ liệu đúng hình và từ chối dữ liệu sai", () => {
    expect(parsePreview(JSON.parse(JSON.stringify(data)))).toEqual(data);
    for (const bad of [null, 1, "x", {}, { items: [], total: -1, sources: [] }, { items: [{ id: "evil", label: "x", chars: 1, included: true, redactions: [] }], total: 1, sources: [] },
      { items: [{ id: "question", label: "x", chars: 1, included: true, redactions: [{ kind: "hack", count: 1 }] }], total: 1, sources: [] },
      { items: [], total: 0, sources: [{ id: "zzz", available: true, on: true }] }]) expect(parsePreview(bad), JSON.stringify(bad)).toBeNull();
  });
  it("includedGroups / maskedCount chỉ tính phần được gửi", () => {
    expect(includedGroups(composed.items)).toEqual(["history", "question", "agents"]);
    expect(maskedCount(composed.items)).toBe(1);
    expect(groupOf("inbox:abc")).toBe("inbox");
    expect(groupOf("attachment:f")).toBe("attachment");
  });
  it("toChoice chỉ ghi khác mặc định; hộp thư là danh sách chọn tay; toggleId tối đa 5", () => {
    expect(toChoice(DEFAULT_CTX, [])).toEqual({});
    expect(toChoice({ agents: false, calendar: true }, ["a"])).toEqual({ agents: false, inbox: ["a"] });
    let l: string[] = [];
    for (const id of ["a", "b", "c", "d", "e", "f"]) l = toggleId(l, id);
    expect(l).toEqual(["b", "c", "d", "e", "f"]);
    expect(toggleId(["a", "b"], "a")).toEqual(["b"]);
    expect(fmtChars(999)).toBe("999");
    expect(fmtChars(1500)).toBe("1.5k");
    expect(fmtChars(25_000)).toBe("25k");
  });
  it("prefs.ctx: mặc định bật, lưu được, dữ liệu hỏng → mặc định", () => {
    expect(DEFAULT_PREFS.ctx).toEqual({ agents: true, calendar: true });
    expect(parsePrefs(JSON.stringify({ ctx: { agents: false } })).ctx).toEqual({ agents: false, calendar: true });
    expect(parsePrefs(JSON.stringify({ ctx: "x" })).ctx).toEqual({ agents: true, calendar: true });
    // Hộp thư KHÔNG được lưu trong prefs (chọn tay từng lượt).
    expect(JSON.stringify(DEFAULT_PREFS)).not.toMatch(/inbox/i);
  });
});

describe("hướng dẫn từng bước khi thiếu CLI / chưa đăng nhập", () => {
  it("not_logged_in: mở terminal → chạy lệnh → trình duyệt → kiểm tra lại; lệnh ưu tiên của main", () => {
    expect(errorSteps("not_logged_in", "claude").map((s) => s.key)).toEqual(["terminal", "login", "browser", "recheck"]);
    expect(errorSteps("not_logged_in", "claude").find((s) => s.key === "login")!.cmd).toBe("claude auth login");
    expect(errorSteps("not_logged_in", "codex", "codex login --x").find((s) => s.key === "login")!.cmd).toBe("codex login --x");
  });
  it("not_installed: Codex có lệnh cài, Claude chỉ có hướng dẫn trang chủ; các mã khác không có bước", () => {
    expect(errorSteps("not_installed", "codex")[0]).toEqual({ key: "install", cmd: "npm install -g @openai/codex" });
    expect(errorSteps("not_installed", "claude")[0]).toEqual({ key: "install" });
    for (const c of ["rate_limited", "timeout", "failed", "offline"] as const) expect(errorSteps(c, "claude")).toEqual([]);
  });
  it("hiển thị danh sách có số, lệnh trong <code>, nút sao chép có nhãn (vi + en)", () => {
    const vi = inLang("vi", h(ErrorSteps, { code: "not_logged_in", provider: "claude" }));
    expect(vi).toContain("<ol");
    expect(vi).toContain("<code>claude auth login</code>");
    expect(vi).toContain('aria-label="Sao chép lệnh"');
    expect(plain(vi)).toContain("Mở một cửa sổ terminal");
    const en = inLang("en", h(ErrorSteps, { code: "not_installed", provider: "codex" }));
    expect(en).toContain("npm install -g @openai/codex");
    expect(en).toContain('aria-label="Copy command"');
    expect(inLang("vi", h(ErrorSteps, { code: "timeout", provider: "claude" }))).toBe("");
  });
});

describe("i18n + CSS của phần riêng tư", () => {
  it("vi và en đủ khóa mới, không rỗng, cùng placeholder", () => {
    const keys = Object.keys(assistantI18n.vi).filter((k) => /^(willSend|src_|chars|totalChars|masked|kind_|reason_|inbox|step|copyCmd|cmdCopied|sendSource|sampleShow)/.test(k));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      const vi = (assistantI18n.vi as Record<string, string>)[k]!, en = (assistantI18n.en as Record<string, string>)[k]!;
      expect(vi.length && en.length, k).toBeTruthy();
      expect([...vi.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), k).toEqual([...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
    }
  });
  it("mọi khóa t('assistant.*') trong OutgoingRow/ErrorSteps tồn tại", () => {
    const root = join(__dirname, "..", "..", "src", "renderer", "assistant");
    const src = ["OutgoingRow.tsx", "ErrorSteps.tsx"].map((f) => readFileSync(join(root, f), "utf8")).join("\n");
    const used = new Set([...src.matchAll(/assistant\.([a-zA-Z_]+)(?:_\$\{)?/g)].map((m) => m[1]!));
    for (const k of used) {
      const exists = k in assistantI18n.vi || Object.keys(assistantI18n.vi).some((x) => x.startsWith(k));
      expect(exists, k).toBe(true);
    }
  });
  it("CSS: chỉ lớp asp-, không animation ngoài transition tắt được khi giảm chuyển động", () => {
    const css = readFileSync(join(__dirname, "..", "..", "src", "renderer", "styles", "assistant-privacy.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const classes = [...css.matchAll(/(?:^|[,}\s])\.([a-zA-Z][\w-]*)/gm)].map((m) => m[1]!);
    expect(classes.filter((c) => !c.startsWith("asp-") && c !== "stage" && c !== "rm" && c !== "sens")).toEqual([]);
    expect(css).toContain("prefers-reduced-motion");
    expect(css).not.toMatch(/@keyframes|animation:/);
  });
  it("tương phản ≥ 4,5:1 cho các cặp màu chữ/nền dùng trong hàng 'Sẽ gửi'", () => {
    const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
    // Nền thấp nhất/sáng nhất có thể có của hộp: thẻ #131318 + lớp trắng 5% ≈ #1c1c21; huy hiệu: --wait pha 14% trên đen ≈ #2a1f07.
    expect(ratio("#9a9aa4", "#1c1c21")).toBeGreaterThanOrEqual(4.5);   // --mut
    expect(ratio("#f2f2f5", "#1c1c21")).toBeGreaterThanOrEqual(4.5);   // --fg
    expect(ratio("#ffb020", "#2a1f07")).toBeGreaterThanOrEqual(4.5);   // huy hiệu --wait
    expect(ratio("#ffb020", "#1c1c21")).toBeGreaterThanOrEqual(4.5);   // chữ "đã che" trong hàng
  });
});

describe("khối quyền hạn thực sự của CLI (Cài đặt)", () => {
  const info = {
    claude: { sandbox: "read-only" as const, tools: [], webSearch: false, note: "Claude chạy không công cụ.", violations: [] },
    codex: { sandbox: "unknown" as const, tools: ["shell"], webSearch: true, note: "Không xác minh được.", violations: ["sandbox danger-full-access"] },
  };
  it("hiển thị trạng thái, công cụ, tra web, ghi chú và cảnh báo (vi + en)", () => {
    const vi = plain(inLang("vi", h(SafetyPanel, { info })));
    expect(vi).toContain("Quyền hạn thực sự của CLI");
    expect(vi).toContain("Chỉ đọc");
    expect(vi).toContain("Không có công cụ nào");
    expect(vi).toContain("Chưa xác minh");
    expect(vi).toContain("Công cụ: shell");
    expect(vi).toContain("sandbox danger-full-access");
    expect(plain(inLang("en", h(SafetyPanel, { info })))).toContain("Read-only");
    expect(plain(inLang("vi", h(SafetyPanel, { info: null })))).toContain("Chưa đọc được");
  });
});
