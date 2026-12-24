// Thẻ duyệt việc rủi ro cao ngay trong bong bóng chat (thay cho cửa sổ nổi cũ): nội dung đầy đủ, không cắt, "Từ chối" là mặc định.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CuPromptView } from "../../src/core/cu/types";
import { CuApprovalCard } from "../../src/renderer/cu/ApprovalCard";
import { makeCuT } from "../../src/renderer/cu/i18n";
import { phaseOf } from "../../src/renderer/cu/useCuControl";

const prompt = (o: Partial<CuPromptView> = {}): CuPromptView => ({ id: "p1", kind: "action", risk: "high", title: "Nhấn Alt+F4", reasons: ["high:hotkey"], preview: null, textLength: null, expiresAt: 30_000, ...o });
const card = (lang: "vi" | "en", o: Partial<CuPromptView> = {}, props: { now?: number; allowReady?: boolean } = {}): string =>
  renderToStaticMarkup(createElement(CuApprovalCard, { t: makeCuT(lang), prompt: prompt(o), now: props.now ?? 0, allowReady: props.allowReady ?? false, onApprove: () => undefined }));
const css = readFileSync(resolve(__dirname, "../../src/renderer/orb/orbchat.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("thẻ duyệt trong bong bóng", () => {
  it("việc định làm, rủi ro, lý do, đếm ngược tự từ chối (vi + en); bấm được cả khối", () => {
    const vi = card("vi", {}, { now: 10_000 });
    for (const s of ["Trợ lý muốn", "Nhấn Alt+F4", "Cao", "đóng chương trình", "Tự từ chối sau 20 giây"]) expect(vi, s).toContain(s);
    expect(vi).toMatch(/<div class="ocb-perm ocb-ask" data-hit="" role="alertdialog"/);
    const en = card("en", {}, { now: 10_000 });
    for (const s of ["The assistant wants to", "High", "Auto-refuse in 20 s", ">Refuse<", ">Allow<"]) expect(en, s).toContain(s);
  });
  it("Từ chối đứng trước, có autofocus và luôn bấm được; Cho phép khóa tới khi qua độ trễ chống bấm nhầm", () => {
    const early = card("vi");
    expect(early).toMatch(/<button[^>]*ocb-deny"[^>]*autofocus[^>]*>Từ chối<\/button><button[^>]*ocb-allow"[^>]*disabled[^>]*>Cho phép<\/button>/);
    expect(early).not.toMatch(/<button[^>]*ocb-deny"[^>]*disabled/);
    expect(card("vi", {}, { allowReady: true })).not.toContain("disabled");
  });
  it("xem trước chữ sắp gõ; nhạy cảm thì chỉ hiện độ dài", () => {
    const shown = card("vi", { preview: "xin chào", textLength: 8 });
    expect(shown).toContain("Sẽ gõ"); expect(shown).toContain("<code>xin chào</code>");
    const hidden = card("en", { preview: null, textLength: 12, reasons: ["high:password"] });
    expect(hidden).toContain("12 characters (hidden because sensitive)"); expect(hidden).not.toContain("<code>");
  });
  it("sắp gửi/xóa: nói rõ đây là nội dung sẽ gửi hay lời của hộp xác nhận; không đọc được thì nhắc tự xem màn hình", () => {
    const send = card("vi", { reasons: ["high:send"], preview: "Chào Lan", previewOf: "send" });
    for (const s of ["Sẽ gửi", "Chào Lan", "không rút lại được"]) expect(send, s).toContain(s);
    expect(send).not.toContain("Sẽ gõ");
    expect(card("vi", { reasons: ["high:send"], preview: null, previewOf: "send" })).toContain("Không đọc được nội dung sắp gửi");
    expect(card("vi", { reasons: ["high:delete"], preview: "Xóa hẳn a.txt?", previewOf: "delete" })).toContain("Hộp xác nhận");
  });
  it("thứ đang được duyệt (nội dung, các bước) đứng TRƯỚC lời giải thích: màn hình thấp phải cuộn thì vẫn thấy ngay", () => {
    const html = card("vi", { reasons: ["high:send"], previewOf: "send", preview: "Chào Lan", steps: ["Nhấn phím enter"] });
    for (const c of ["ocb-ask-pre", "ocb-ask-steps"]) expect(html.indexOf(c), c).toBeLessThan(html.indexOf("ocb-ask-why"));
  });
  it("lô nhiều bước: liệt kê đủ từng bước + số bước còn lại; thẻ đơn không có danh sách", () => {
    const html = card("vi", { title: "Làm 8 thao tác liền", steps: ["Nhấp chuột trái tại (1, 1)", "Gõ “xin chào” (8 ký tự)", "Nhấn phím ctrl+s"], moreSteps: 2 });
    for (const s of ["Nhấp chuột trái tại (1, 1)", "Gõ “xin chào” (8 ký tự)", "Nhấn phím ctrl+s", "+2 bước nữa", "hỏi lại"]) expect(html, s).toContain(s);
    expect(card("en", { preview: "abc", textLength: 3 })).not.toContain("ocb-ask-steps");
  });
  it("ứng dụng và cửa sổ sẽ nhận thao tác; tên trùng nhau không lặp lại", () => {
    expect(card("vi", { app: { name: "Zalo", window: "Thắng" } })).toContain("Ứng dụng: Zalo · Cửa sổ: Thắng");
    expect(card("vi", { app: { name: "Zalo", window: "Zalo" } })).toMatch(/Ứng dụng: Zalo</);
    expect(card("vi")).not.toContain("ocb-ask-app");
  });
  it("thẻ gửi nêu ô soạn (có tên người nhận); không đọc được thì nói thẳng; thẻ khác không có dòng này", () => {
    const send = (to?: string) => card("vi", { reasons: ["high:send"], previewOf: "send", preview: "abc", ...(to === undefined ? {} : { to }) });
    expect(send("Nhập @, tin nhắn tới Lan")).toContain("Ô soạn: Nhập @, tin nhắn tới Lan");
    expect(send("")).toContain("Không đọc được người nhận");
    expect(send()).not.toContain("ocb-ask-to");
  });
  it("gợi ý trả lời bằng giọng chỉ hiện khi main báo voiceHint; việc gửi, xóa, trả tiền nêu đúng câu phải nói", () => {
    expect(card("vi")).not.toContain("ocb-ask-say");
    expect(card("vi", { voiceHint: true })).toContain("Nói “đồng ý” hoặc “thôi”");
    for (const [reason, vi, en] of [["high:send", "đồng ý gửi", "confirm send"], ["high:delete", "đồng ý xóa", "confirm delete"], ["high:purchase", "đồng ý mua", "confirm purchase"]] as const) {
      expect(card("vi", { reasons: [reason], voiceHint: true }), reason).toContain(`Nói “${vi}” hoặc “thôi”`);
      expect(card("en", { reasons: [reason], voiceHint: true }), reason).toContain(`Say “${en}” or “no”`);
    }
  });
  it("chuỗi từ main được thoát HTML", () => {
    const html = card("vi", { title: "<img src=x onerror=alert(1)>", preview: "<script>x</script>", textLength: 17, app: { name: "<b>", window: "<i>" }, to: "<u>", steps: ["<svg>"] });
    for (const tag of ["<img", "<script", "<b>", "<i>", "<u>", "<svg"]) expect(html, tag).not.toContain(tag);
    expect(html).toContain("&lt;img");
  });
  it("nội dung đang duyệt không bị cắt: chữ dài hiện đủ tới 600 ký tự, phần giữa cuộn (đi tới được bằng bàn phím), hàng nút đứng yên", () => {
    const title = `Gõ ${"rất dài ".repeat(40)}hết`;
    const html = card("vi", { title, preview: "z".repeat(500), textLength: 500 });
    expect(html).toContain(`>${title}</p>`); expect(html).toContain("z".repeat(500));
    expect(html).toMatch(/<div id="ocb-ask-d" class="ocb-ask-body sens" tabindex="0">/);
    expect(css).toMatch(/\.ocb-ask-body\s*\{[^}]*overflow-y:\s*auto/);
    for (const cls of ["ocb-ask-act", "ocb-ask-app", "ocb-ask-why", "ocb-ask-pre", "ocb-ask-steps"])
      expect(css, cls).not.toMatch(new RegExp(`\\.${cls}(?![\\w-])[^{}]*\\{[^}]*(overflow:\\s*hidden|nowrap|max-height|line-clamp|ellipsis)`));
    expect(css).toMatch(/\.ocb-ask > \.ocb-perm-b\s*\{[^}]*flex:\s*none/);
    expect(css).toMatch(/\.ocb-btn:disabled\s*\{[^}]*opacity/);
  });
});

describe("pha điều khiển máy từ main", () => {
  it("chỉ working/paused; dữ liệu lạ hay thiếu coi như không điều khiển", () => {
    expect(phaseOf({ phase: "working" })).toBe("working");
    expect(phaseOf({ phase: "paused" })).toBe("paused");
    expect(phaseOf({ phase: "idle" })).toBe("idle");
    for (const v of [null, undefined, {}, { phase: "lạ" }]) expect(phaseOf(v as never)).toBe("idle");
  });
});
