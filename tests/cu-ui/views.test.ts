import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CuAuditRecord, CuSessionView, CuStatusView } from "../../src/core/cu/types";
import { makeCuT } from "../../src/renderer/cu/i18n";
import { CU_DEFAULTS, CuSettingsView, type CuSettingsViewProps } from "../../src/renderer/cu/SettingsView";
import { readCfg } from "../../src/renderer/cu/SettingsPage";
import { tab } from "../../src/renderer/settings-tabs/cu";

const sess = (o: Partial<CuSessionView> = {}): CuSessionView => ({ id: "s1", state: "running", level: "ask-medium", startedAt: 0, expiresAt: 90_000, remainingMs: 90_000, actionCount: 4, current: "Nhấp chuột trái tại (320, 240)", pauseReason: null, stopReason: null, prompt: null, ...o });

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
