import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CuAuditRecord, CuSessionView, CuStatusView } from "../../src/core/cu/types";
import { makeCuT } from "../../src/renderer/cu/i18n";
import { CU_DEFAULTS, CuSettingsView, type CuSettingsViewProps } from "../../src/renderer/cu/SettingsView";
import { readCfg } from "../../src/renderer/cu/SettingsPage";
import { tab } from "../../src/renderer/settings-tabs/cu";

const sess = (o: Partial<CuSessionView> = {}): CuSessionView => ({ id: "s1", state: "running", level: "ask-medium", startedAt: 0, actionCount: 4, current: "Nhấp chuột trái tại (320, 240)", pauseReason: null, stopReason: null, prompt: null, ...o });

// ---------------------------------------------------------------- Cài đặt

const noop = () => undefined;
const on: CuSettingsViewProps["on"] = { toggleEnable: noop, confirmEnable: noop, cancelEnable: noop, setCfg: noop, setStartLevel: noop, start: noop, stop: noop, reloadAudit: noop, clearAudit: noop };
const sstat = (o: Partial<CuStatusView> = {}): CuStatusView => ({ supported: true, enabled: true, canStart: true, blocker: null, session: null, hotkey: CU_DEFAULTS.hotkey, lastStop: null, ...o });
const audit = (o: Partial<CuAuditRecord> = {}): CuAuditRecord => ({ ts: 1_700_000_000_000, sid: "abc", seq: 1, type: "click", risk: "medium", decision: "approved", ok: true, summary: "Nhấp chuột trái tại (1, 2)", sensitive: false, ...o });

function settings(lang: "vi" | "en", o: Partial<CuSettingsViewProps> = {}): string {
  const p: CuSettingsViewProps = {
    t: makeCuT(lang), lang, status: sstat(), cfg: { ...CU_DEFAULTS, enabled: true }, confirmingEnable: false, startLevel: "ask-medium", starting: false,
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
  it("đã bật và canStart: có hai mức, phím dừng, giới hạn, nút Bắt đầu phiên", () => {
    const html = settings("vi");
    for (const s of ["Hỏi từng hành động", "Chỉ hỏi việc rủi ro cao", "luôn hỏi bạn và không có cách bỏ qua", "Phím dừng khẩn cấp", "Giới hạn hành động mỗi phút", "Bắt đầu phiên", "Nhật ký điều khiển"]) expect(html, s).toContain(s);
    expect(html).toMatch(/role="radio"[^>]*aria-checked="true"/);
  });
  it("không canStart (ví dụ đang nạp hoặc bị chặn): KHÔNG có nút Bắt đầu phiên", () => {
    expect(settings("vi", { status: sstat({ canStart: false, blocker: "disabled" }) })).not.toContain("Bắt đầu phiên</span>");
    expect(settings("vi", { status: null })).not.toContain("Bắt đầu phiên</span>");
  });
  it("có phiên: trạng thái, số hành động, hành động hiện tại, nút Dừng; không còn nút Bắt đầu", () => {
    const html = settings("vi", { status: sstat({ canStart: false, session: sess() }) });
    expect(html).toContain("Trợ lý đang điều khiển máy");
    expect(html).toContain("Nhấp chuột trái tại (320, 240)");
    expect(html).toMatch(/<button[^>]*>.*Dừng<\/span>/);
    expect(html).not.toContain("Bắt đầu phiên</span>");
  });
  it("không còn giới hạn thời gian: không đếm ngược, không gia hạn, không số phút, không công tắc tự bắt đầu", () => {
    for (const html of [settings("vi"), settings("vi", { status: sstat({ canStart: false, session: sess() }) })])
      for (const s of ["Thời hạn", "Thời gian còn lại", "Gia hạn", "phút của phiên", "Bắt đầu điều khiển ngay"]) expect(html, s).not.toContain(s);
    expect(Object.keys(CU_DEFAULTS).sort()).toEqual(["enabled", "hotkey", "level", "maxActionsPerMin", "showPointer", "yieldToUser"]);
    expect(readCfg({ maxMinutes: 5, autoStart: false })).not.toHaveProperty("maxMinutes");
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
  it("mặc định: mức ask-high đứng đầu", () => {
    expect(CU_DEFAULTS.level).toBe("ask-high");
    expect(readCfg({}).level).toBe("ask-high");
  });
  it("mô tả mức nói rõ việc nào còn hỏi", () => {
    const vi = settings("vi");
    for (const s of ["gỡ phần mềm", "xóa tệp", "định dạng", "gửi", "trả tiền", "mật khẩu", "lệnh"]) expect(vi, s).toContain(s);
  });
});
