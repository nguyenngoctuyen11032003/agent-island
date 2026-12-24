import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CuAuditRecord, CuPromptView, CuSessionView, CuStatusView } from "../../src/core/cu/types";
import { makeCuT } from "../../src/renderer/cu/i18n";
import type { CuOverlayStatus } from "../../src/renderer/cu/model";
import { OverlayView, type OverlayViewProps } from "../../src/renderer/cu/OverlayView";
import { CU_DEFAULTS, CuSettingsView, type CuSettingsViewProps } from "../../src/renderer/cu/SettingsView";
import { readCfg } from "../../src/renderer/cu/SettingsPage";
import { tab } from "../../src/renderer/settings-tabs/cu";

const sess = (o: Partial<CuSessionView> = {}): CuSessionView => ({ id: "s1", state: "running", level: "ask-medium", startedAt: 0, expiresAt: 90_000, remainingMs: 90_000, actionCount: 4, current: "Nhấp chuột trái tại (320, 240)", pauseReason: null, stopReason: null, prompt: null, ...o });
const prompt = (o: Partial<CuPromptView> = {}): CuPromptView => ({ id: "p1", kind: "action", risk: "medium", title: "Gõ chữ vào ô tìm kiếm", reasons: ["medium"], preview: null, textLength: null, expiresAt: 30_000, ...o });
const stat = (session: CuSessionView | null, o: Partial<CuOverlayStatus> = {}): CuOverlayStatus => ({ supported: true, enabled: true, canStart: false, blocker: null, session, hotkey: "Ctrl+Alt+Shift+S", lastStop: null, ...o });

function overlay(lang: "vi" | "en", status: CuOverlayStatus | null, o: Partial<OverlayViewProps> = {}): string {
  const noop = () => undefined;
  return renderToStaticMarkup(createElement(OverlayView, { t: makeCuT(lang), status, now: 0, allowReady: false, onApprove: noop, onStop: noop, ...o }));
}

describe("overlay", () => {
  it("không có phiên: trống", () => {
    expect(overlay("vi", null)).not.toContain("cuo-card");
    expect(overlay("vi", stat(null))).not.toContain("cuo-card");
  });
  it("đang chạy: tiêu đề, hành động hiện tại, đếm ngược, nút Dừng và phím dừng khẩn cấp (vi + en)", () => {
    const vi = overlay("vi", stat(sess()));
    expect(vi).toContain("Đang điều khiển máy");
    expect(vi).toContain("Nhấp chuột trái tại (320, 240)");
    expect(vi).toContain("01:30");
    expect(vi).toMatch(/<button[^>]*class="[^"]*cuo-stop[^"]*"[^>]*>.*Dừng/);
    expect(vi).toContain("Ctrl + Alt + Shift + S");
    expect(vi).toContain("hoặc Esc×2");
    const en = overlay("en", stat(sess({ current: null, actionCount: 0 })));
    expect(en).toContain("Controlling this PC");
    expect(en).toContain("Waiting for the assistant");
    expect(en).toContain(">Stop<");
  });
  it("giữa hai bước (đã làm ít nhất một): nói đang chờ bước tiếp theo, không phải chưa làm gì", () => {
    expect(overlay("vi", stat(sess({ current: null })))).toContain("Đang chờ bước tiếp theo");
    expect(overlay("en", stat(sess({ current: null })))).toContain("next step");
  });
  it("armed: tiêu đề riêng", () => {
    expect(overlay("vi", stat(sess({ state: "armed", current: null })))).toContain("Sẵn sàng điều khiển");
  });
  it("tạm dừng: Tiếp tục bị khóa lúc đầu và mở sau độ trễ; Dừng luôn bấm được", () => {
    const paused = stat(sess({ state: "paused", pauseReason: "user-input", prompt: prompt({ kind: "resume", title: "", reasons: [] }) }));
    const early = overlay("vi", paused);
    expect(early).toContain("Đã tạm dừng");
    expect(early).toMatch(/<button[^>]*disabled[^>]*>.*Tiếp tục/);
    expect(early).not.toMatch(/<button[^>]*disabled[^>]*>.*Dừng<\/span>/);
    expect(overlay("vi", paused, { allowReady: true })).not.toMatch(/<button[^>]*disabled/);
  });
  it("thẻ duyệt: Cho phép disabled lúc đầu, Từ chối luôn bấm được và có autofocus; hiện rủi ro, lý do, đếm ngược", () => {
    const st = stat(sess({ prompt: prompt({ risk: "high", reasons: ["high:hotkey"], title: "Nhấn Alt+F4", expiresAt: 30_000 }) }));
    const html = overlay("vi", st, { now: 10_000 });
    expect(html).toContain("Nhấn Alt+F4");
    expect(html).toContain("Cao");
    expect(html).toContain("đóng chương trình");
    expect(html).toContain("Tự từ chối sau 20 giây");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Cho phép/);
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>.*Từ chối/);
    expect(html).toContain("autofocus");
    expect(overlay("vi", st, { allowReady: true })).not.toMatch(/<button[^>]*disabled/);
  });
  it("xem trước chữ sắp gõ; nhạy cảm thì chỉ hiện độ dài, không lộ chữ", () => {
    const shown = overlay("vi", stat(sess({ prompt: prompt({ preview: "xin chào", textLength: 8 }) })));
    expect(shown).toContain("xin chào");
    const hidden = overlay("en", stat(sess({ prompt: prompt({ preview: null, textLength: 12, risk: "high", reasons: ["high:password"] }) })));
    expect(hidden).toContain("12 characters (hidden because sensitive)");
  });
  it("sắp gửi/xóa: nói rõ đây là nội dung sẽ gửi hay lời của hộp xác nhận; không đọc được thì nhắc tự xem màn hình", () => {
    const h = (o: Record<string, unknown>) => overlay("vi", stat(sess({ prompt: prompt({ risk: "high", reasons: ["high:send"], ...o }) })));
    const send = h({ preview: "Chào Lan", previewOf: "send" }); expect(send).toContain("Sẽ gửi"); expect(send).toContain("Chào Lan"); expect(send).toContain("không rút lại được"); expect(send).not.toContain("Sẽ gõ");
    expect(h({ preview: null, previewOf: "send" })).toContain("Không đọc được nội dung sắp gửi"); expect(h({ preview: "Xóa hẳn a.txt?", previewOf: "delete", reasons: ["high:delete"] })).toContain("Hộp xác nhận");
  });
  it("chuỗi từ main được thoát HTML", () => {
    const html = overlay("vi", stat(sess({ current: "<img src=x onerror=alert(1)>" })));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
  it("đề xuất phiên: có số phút, Bắt đầu bị khóa lúc đầu, Từ chối bấm được", () => {
    const st = stat(null, { prompt: prompt({ kind: "propose", minutes: 30, title: "", reasons: [] }) });
    const html = overlay("vi", st);
    expect(html).toContain("Điều khiển máy trong 30 phút?");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Bắt đầu/);
    // Thẻ thấp: đoạn giải thích chỉ còn cho trình đọc màn hình, vẫn được aria-describedby trỏ tới.
    expect(html).toMatch(/<p id="cuo-d" class="ai-sr">[^<]*phím dừng khẩn cấp/);
    expect(overlay("en", st, { allowReady: true })).toContain("Control this PC for 30 minutes?");
  });
  it("đã dừng: nêu lý do", () => {
    expect(overlay("vi", stat(sess({ state: "stopped", stopReason: "expired" })))).toContain("Phiên đã hết giờ.");
  });
  it("nút chỉ-icon (nếu có) đều có aria-label: overlay không dùng nút chỉ icon, nút nào cũng có chữ", () => {
    const html = overlay("vi", stat(sess()));
    for (const m of html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)) expect(m[1]!.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- Cài đặt

const noop = () => undefined;
const on: CuSettingsViewProps["on"] = { toggleEnable: noop, confirmEnable: noop, cancelEnable: noop, setCfg: noop, setStartLevel: noop, setStartMinutes: noop, start: noop, stop: noop, extend: noop, reloadAudit: noop, clearAudit: noop };
const sstat = (o: Partial<CuStatusView> = {}): CuStatusView => ({ supported: true, enabled: true, canStart: true, blocker: null, session: null, hotkey: CU_DEFAULTS.hotkey, lastStop: null, ...o });
const audit = (o: Partial<CuAuditRecord> = {}): CuAuditRecord => ({ ts: 1_700_000_000_000, sid: "abc", seq: 1, type: "click", risk: "medium", decision: "approved", ok: true, summary: "Nhấp chuột trái tại (1, 2)", sensitive: false, ...o });

function settings(lang: "vi" | "en", o: Partial<CuSettingsViewProps> = {}): string {
  const p: CuSettingsViewProps = {
    t: makeCuT(lang), lang, status: sstat(), cfg: { ...CU_DEFAULTS, enabled: true }, now: 0, confirmingEnable: false, startLevel: "ask-medium", startMinutes: 30, starting: false,
    startError: null, audit: [], auditError: false, otherHotkeys: [], on, ...o,
  };
  return renderToStaticMarkup(createElement("div", null, CuSettingsView(p)));
}

describe("trang Cài đặt", () => {
  it("mặc định TẮT: chỉ giải thích + công tắc, không có nút Bắt đầu, không có mức/nhật ký", () => {
    const html = settings("vi", { cfg: { ...CU_DEFAULTS, enabled: false }, status: sstat({ enabled: false, canStart: false, blocker: "disabled" }) });
    expect(html).toContain("Bật điều khiển máy");
    expect(html).toContain("Mặc định TẮT");
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"/);
    expect(html).not.toContain("Bắt đầu phiên");
    expect(html).not.toContain("Nhật ký điều khiển");
    expect(html).not.toContain("Hỏi từng hành động");
  });
  it("bật lần đầu: hiện bước xác nhận 2 nhịp, công tắc chưa lưu", () => {
    const html = settings("en", { cfg: { ...CU_DEFAULTS, enabled: false }, confirmingEnable: true });
    expect(html).toContain("Before you turn it on");
    expect(html).toContain("I understand, turn it on");
    expect(html).not.toContain("Session level");
  });
  it("không hỗ trợ (không phải Windows): chỉ dòng giải thích, không công tắc", () => {
    const html = settings("vi", { cfg: { ...CU_DEFAULTS, enabled: false }, status: sstat({ supported: false, canStart: false, blocker: "unsupported" }) });
    expect(html).toContain("chỉ hỗ trợ trên Windows");
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain("Bắt đầu phiên");
  });
  it("đã bật và canStart: có hai mức, thời hạn, phím dừng, giới hạn, nút Bắt đầu phiên", () => {
    const html = settings("vi");
    for (const s of ["Hỏi từng hành động", "Chỉ hỏi việc rủi ro cao", "luôn hỏi bạn và không có cách bỏ qua", "Thời hạn tối đa của phiên", "Phím dừng khẩn cấp", "Giới hạn hành động mỗi phút", "Bắt đầu phiên", "Nhật ký điều khiển"]) expect(html, s).toContain(s);
    expect(html).toMatch(/role="radio"[^>]*aria-checked="true"/);
  });
  it("không canStart (ví dụ đang nạp hoặc bị chặn): KHÔNG có nút Bắt đầu phiên", () => {
    expect(settings("vi", { status: sstat({ canStart: false, blocker: "disabled" }) })).not.toContain("Bắt đầu phiên</span>");
    expect(settings("vi", { status: null })).not.toContain("Bắt đầu phiên</span>");
  });
  it("có phiên: trạng thái, đếm ngược, số hành động, hành động hiện tại, nút Dừng + Gia hạn; không còn nút Bắt đầu", () => {
    const html = settings("vi", { status: sstat({ canStart: false, session: sess() }), now: 30_000 });
    expect(html).toContain("Trợ lý đang điều khiển máy");
    expect(html).toContain("01:00");
    expect(html).toContain("Nhấp chuột trái tại (320, 240)");
    expect(html).toContain("Gia hạn thêm 10 phút");
    expect(html).toMatch(/<button[^>]*>.*Dừng<\/span>/);
    expect(html).not.toContain("Bắt đầu phiên</span>");
  });
  it("lý do dừng của phiên gần nhất và lỗi bắt đầu hiện bằng chữ thân thiện", () => {
    const html = settings("en", { status: sstat({ lastStop: { reason: "hotkey", at: 1_700_000_000_000 } }), startError: "cu.startFail_hotkey_unavailable" });
    expect(html).toContain("You pressed the emergency stop key.");
    expect(html).toContain("Could not register the emergency stop key");
  });
  it("nhật ký: trạng thái rỗng, lỗi, và dòng có độ dài chữ đã gõ + cờ nhạy cảm", () => {
    expect(settings("vi", { audit: [] })).toContain("Chưa có hành động nào được ghi.");
    expect(settings("vi", { auditError: true })).toContain("Không đọc được nhật ký.");
    const html = settings("vi", { audit: [audit({ type: "type_text", textLength: 12, sensitive: true, risk: "high", decision: "denied", summary: "Gõ chữ" })] });
    expect(html).toContain("Gõ chữ");
    expect(html).toContain("12 ký tự");
    expect(html).toContain("nhạy cảm");
    expect(html).toContain("Bạn từ chối");
  });
  it("nút xóa nhật ký bị khóa khi nhật ký rỗng; có nút Tải lại", () => {
    const html = settings("vi", { audit: [] });
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Xóa nhật ký/);
    expect(html).toContain("Tải lại");
  });
  it("tab đăng ký đúng: id, nhãn, index() trả cây hàng", () => {
    expect(tab.id).toBe("cu");
    expect(tab.label).toBe("cu.page");
    expect(typeof tab.index).toBe("function");
  });
});

describe("chính sách mới trong Cài đặt: làm ngay, chỉ hỏi việc nguy hiểm", () => {
  it("mặc định: mức ask-high đứng đầu và autoStart bật", () => {
    expect(CU_DEFAULTS.level).toBe("ask-high");
    expect(CU_DEFAULTS.autoStart).toBe(true);
    expect(readCfg({}).autoStart).toBe(true);
    expect(readCfg({}).level).toBe("ask-high");
    expect(readCfg({ autoStart: false }).autoStart).toBe(false);
  });
  it("có công tắc 'Bắt đầu điều khiển ngay khi tôi ra lệnh' (vi + en), phản ánh cấu hình", () => {
    const vi = settings("vi");
    expect(vi).toContain("Bắt đầu điều khiển ngay khi tôi ra lệnh");
    expect(vi).toMatch(/role="switch"[^>]*aria-checked="true"[^>]*aria-label="Bắt đầu điều khiển ngay khi tôi ra lệnh"/);
    const off = settings("vi", { cfg: { ...CU_DEFAULTS, enabled: true, autoStart: false } });
    expect(off).toMatch(/role="switch"[^>]*aria-checked="false"[^>]*aria-label="Bắt đầu điều khiển ngay khi tôi ra lệnh"/);
    expect(settings("en")).toContain("Start controlling as soon as I ask");
    expect(settings("vi", { cfg: { ...CU_DEFAULTS, enabled: false } })).not.toContain("Bắt đầu điều khiển ngay khi tôi ra lệnh");
  });
  it("mô tả mức nói rõ việc nào còn hỏi", () => {
    const vi = settings("vi");
    for (const s of ["gỡ phần mềm", "xóa tệp", "định dạng", "gửi", "trả tiền", "mật khẩu", "lệnh"]) expect(vi, s).toContain(s);
  });
});

describe("gợi ý trả lời bằng giọng nói trên thẻ", () => {
  it("chỉ hiện khi main báo voiceHint: thẻ hành động, đề xuất và tạm dừng (lời riêng cho tiếp tục)", () => {
    const ask = (voiceHint?: boolean) => overlay("vi", stat(sess({ prompt: prompt(voiceHint ? { voiceHint } : {}) })));
    expect(ask()).not.toContain("cuo-say");
    expect(ask(true)).toContain("Nói “đồng ý” hoặc “thôi”");
    expect(overlay("en", stat(null, { prompt: prompt({ kind: "propose", voiceHint: true }) }))).toContain("Say “confirm” or “no”");
    const paused = overlay("vi", stat(sess({ state: "paused", prompt: prompt({ kind: "resume", voiceHint: true }) })));
    expect(paused).toContain("Nói “tiếp tục” hoặc “thôi”"); expect(paused).not.toContain("Bạn vừa chạm chuột/phím");
    expect(overlay("vi", stat(sess({ state: "paused", prompt: prompt({ kind: "resume" }) })))).toContain("Bạn vừa chạm chuột/phím");
  });
  it("thẻ gửi, xóa, trả tiền: gợi ý nêu đúng câu phải nói (câu “đồng ý” trống không đủ)", () => {
    for (const [reason, vi, en] of [["high:send", "đồng ý gửi", "confirm send"], ["high:delete", "đồng ý xóa", "confirm delete"], ["high:purchase", "đồng ý mua", "confirm purchase"]] as const) {
      const pr = prompt({ risk: "high", reasons: [reason], voiceHint: true });
      expect(overlay("vi", stat(sess({ prompt: pr }))), reason).toContain(`Nói “${vi}” hoặc “thôi”`);
      expect(overlay("en", stat(sess({ prompt: pr }))), reason).toContain(`Say “${en}” or “no”`);
    }
  });
  it("đã từng trả lời bằng giọng thì chừa sẵn dòng gợi ý: gợi ý hiện ra không đẩy nút; thẻ chỉ bấm nút thì không chừa", async () => {
    const { overlayHeight } = await import("../../src/main/cu/overlay");
    const h = (o: Partial<CuPromptView>, reserve: boolean) => { const pr = prompt(o); return overlayHeight(stat(sess({ prompt: pr }), { prompt: pr }) as never, reserve); };
    expect(h({}, true)).toBe(h({ voiceHint: true }, true));
    expect(h({}, true)).toBe(h({}, false) + 24);
    expect(h({ risk: "high", reasons: ["high:uac"] }, true)).toBe(h({ risk: "high", reasons: ["high:uac"] }, false));
  });
  it("cửa sổ overlay cao thêm đúng một dòng khi có gợi ý (thanh tạm dừng giữ nguyên chiều cao)", async () => {
    const { overlayHeight } = await import("../../src/main/cu/overlay");
    const card = (o: Partial<CuPromptView>) => { const pr = prompt(o); return overlayHeight(stat(sess({ prompt: pr }), { prompt: pr }) as never); };
    expect(card({ voiceHint: true })).toBe(card({}) + 24);
    const prop = (o: Partial<CuPromptView>) => overlayHeight(stat(null, { prompt: prompt({ kind: "propose", ...o }) }) as never);
    expect(prop({ voiceHint: true })).toBe(prop({}) + 24);
    const paused = (o: Partial<CuPromptView>) => overlayHeight(stat(sess({ state: "paused", prompt: prompt({ kind: "resume", ...o }) })) as never);
    expect(paused({ voiceHint: true })).toBe(paused({}));
  });
});

describe("D-F3: thẻ duyệt lô liệt kê từng bước", () => {
  it("hiện đủ các bước + '+N bước nữa' và nói rõ sẽ hỏi lại; chữ gõ dài hiện tới 600 ký tự", () => {
    const html = overlay("vi", stat(sess({ prompt: prompt({ title: "Làm 8 thao tác liền", steps: ["Nhấp chuột trái tại (1, 1)", "Gõ “xin chào” (8 ký tự)", "Nhấn phím ctrl+s"], moreSteps: 2 }) })));
    expect(html).toContain("Nhấp chuột trái tại (1, 1)"); expect(html).toContain("Gõ “xin chào” (8 ký tự)"); expect(html).toContain("Nhấn phím ctrl+s");
    expect(html).toContain("+2 bước nữa"); expect(html).toContain("hỏi lại");
    const long = overlay("en", stat(sess({ prompt: prompt({ preview: "z".repeat(500), textLength: 500 }) })));
    expect(long).toContain("z".repeat(500)); expect(long).toContain("cuo-long");
  });
  it("thẻ đơn (không lô) không có danh sách bước", () => { expect(overlay("en", stat(sess({ prompt: prompt({ preview: "abc", textLength: 3 }) })))).not.toContain("cuo-steps"); });
  it("cửa sổ overlay ôm sát thẻ: mỗi dạng có chiều cao nhỏ cố định", async () => {
    const { overlayHeight, OVERLAY_WIDTH } = await import("../../src/main/cu/overlay");
    expect(OVERLAY_WIDTH).toBe(320);
    const h = (st: CuOverlayStatus) => overlayHeight(st as never);
    expect(h(stat(sess()))).toBe(64);
    expect(h(stat(sess({ state: "armed" })))).toBe(64);
    expect(h(stat(sess({ state: "stopped", stopReason: "user" })))).toBe(48);
    expect(h(stat(sess({ state: "paused" })))).toBe(52);
    expect(h(stat(null, { prompt: prompt({ kind: "propose" }) }))).toBe(80);
    const card = (o: Partial<CuPromptView>) => { const pr = prompt(o); return h(stat(sess({ prompt: pr }), { prompt: pr })); };
    expect(card({})).toBe(160);
    expect(card({ preview: "abc", textLength: 3 })).toBe(200);
    expect(h(stat(null))).toBe(0);
  });
  it("nội dung cần duyệt không bị giấu: vùng cuộn được, không cắt dòng, không rút gọn việc dài", () => {
    const css = readFileSync(resolve(__dirname, "../../src/renderer/cu/overlay.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/\.cuo-ask\s*\{[^}]*overflow-y:\s*auto/);
    expect(css, "không cắt dòng").not.toMatch(/line-clamp|text-overflow:\s*ellipsis[^}]*-webkit/);
    for (const cls of ["cuo-act", "cuo-app", "cuo-why", "cuo-pre", "cuo-steps", "cuo-to"]) expect(css, cls).not.toMatch(new RegExp(`\\.${cls}[^{}]*\\{[^}]*(overflow:\\s*hidden|nowrap|max-height)`));
    const title = `Gõ ${"rất dài ".repeat(40)}hết`;
    expect(overlay("vi", stat(sess({ prompt: prompt({ title }) })))).toContain(`>${title}</div>`);
  });
  it("không còn khung đen: cửa sổ bằng đúng thẻ (không đệm, không bóng đổ, bo góc 14px bằng token)", () => {
    const css = readFileSync(resolve(__dirname, "../../src/renderer/cu/overlay.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/box-shadow\s*:\s*var\(--ai-shadow/);
    expect(css).toMatch(/\.cuo\s*\{[^}]*padding:\s*0[;\s]/);
    expect(css).toMatch(/\.cuo-card\s*\{[^}]*border-radius:\s*var\(--ai-r-md\)/);
    const lnc = readFileSync(resolve(__dirname, "../../src/renderer/styles/launcher.css"), "utf8");
    expect(lnc).not.toMatch(/\.lnc\s*\{[^}]*--ai-shadow-[23]/);
  });
  it("chiều cao overlay tăng theo số bước/chữ dài (main) để không cắt nội dung", async () => {
    const { overlayHeight } = await import("../../src/main/cu/overlay");
    const h = (o: Record<string, unknown>) => { const pr = prompt(o); return overlayHeight(stat(sess({ prompt: pr }), { prompt: pr }) as never); };
    const base = h({});
    // Mỗi bước (và dòng "+N bước nữa") được ít nhất một dòng chữ nhỏ (16); bước dài được thêm dòng. Thiếu nữa thì thẻ cuộn (test ở dưới).
    expect(h({ steps: ["a", "b", "c"], moreSteps: 1 })).toBeGreaterThanOrEqual(base + 4 * 16);
    expect(h({ steps: ["a".repeat(100), "b", "c"] })).toBeGreaterThan(h({ steps: ["a", "b", "c"] }));
    expect(h({ steps: Array.from({ length: 5 }, (_, i) => `Nhấp chuột trái tại (${i}, ${i})`) }), "thẻ nhiều bước không phình").toBeLessThanOrEqual(base + 5 * 16);
    expect(h({ reasons: ["high:delete", "medium:new-app"] }), "hai lý do cần thêm chỗ").toBeGreaterThan(base);
    expect(h({ preview: "q".repeat(400), textLength: 400 })).toBeGreaterThan(base);
    expect(h({ app: { name: "Zalo", window: "Thắng" } })).toBeGreaterThan(base); // thêm một dòng ứng dụng
  });
  it("thẻ duyệt nêu ứng dụng và cửa sổ sẽ nhận thao tác; tên trùng nhau không lặp lại; lý do ứng dụng mới có câu riêng", () => {
    const card = (app: { name: string; window: string } | undefined) => overlay("vi", stat(sess({ prompt: prompt({ reasons: ["medium:new-app"], app }) })));
    expect(card({ name: "Zalo", window: "Thắng" })).toContain("Ứng dụng: Zalo · Cửa sổ: Thắng"); expect(card({ name: "Zalo", window: "Zalo" })).toMatch(/Ứng dụng: Zalo</);
    expect(card(undefined)).not.toContain("cuo-app"); expect(card(undefined)).toContain("Lần đầu trợ lý thao tác ở đây");
  });
  it("thẻ gửi nêu ô soạn (có tên người nhận); không đọc được thì nói thẳng; thẻ khác không có dòng này", async () => {
    const card = (to?: string) => overlay("vi", stat(sess({ prompt: prompt({ risk: "high", reasons: ["high:send"], previewOf: "send", preview: "abc", ...(to === undefined ? {} : { to }) }) })));
    expect(card("Nhập @, tin nhắn tới Lan")).toContain("Ô soạn: Nhập @, tin nhắn tới Lan");
    expect(card("")).toContain("Không đọc được người nhận"); expect(card()).not.toContain("Ô soạn"); expect(card()).not.toContain("người nhận:");
    const { overlayHeight } = await import("../../src/main/cu/overlay");
    const h = (o: Record<string, unknown>) => { const pr = prompt(o); return overlayHeight(stat(sess({ prompt: pr }), { prompt: pr }) as never); };
    expect(h({ to: "" })).toBeGreaterThan(h({}));
  });
});
