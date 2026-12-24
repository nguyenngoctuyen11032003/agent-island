import { describe, expect, it } from "vitest";
import type { CuPromptView, CuSessionView, CuStatusView } from "../../src/core/cu/types";
import { STOP_REASONS } from "../../src/core/cu/types";
import cu from "../../src/renderer/i18n/cu";
import { APPROVE_DELAY_MS, OVERLAY_HEIGHT, actionKey, approveReady, clip, decisionKey, fill, fmtClock, overlayMode, promptOf, promptSecondsLeft, reasonKey, reasonKeys, riskKey, startFailKey, stopKey, type CuOverlayStatus } from "../../src/renderer/cu/model";
import { makeCuT } from "../../src/renderer/cu/i18n";

const sess = (o: Partial<CuSessionView> = {}): CuSessionView => ({ id: "s1", state: "running", level: "ask-medium", startedAt: 0, expiresAt: 60_000, remainingMs: 60_000, actionCount: 3, current: null, pauseReason: null, stopReason: null, prompt: null, ...o });
const base = (session: CuSessionView | null, extra: Partial<CuOverlayStatus> = {}): CuOverlayStatus => ({ supported: true, enabled: true, canStart: false, blocker: null, session, hotkey: "Ctrl+Alt+Shift+S", lastStop: null, ...extra });
const prompt = (o: Partial<CuPromptView> = {}): CuPromptView => ({ id: "p1", kind: "action", risk: "medium", title: "Nhấp", reasons: ["medium"], preview: null, textLength: null, expiresAt: 10_000, ...o });

describe("định dạng", () => {
  it("fmtClock làm tròn lên và có giờ khi ≥ 1h", () => {
    expect(fmtClock(0)).toBe("00:00");
    expect(fmtClock(1)).toBe("00:01");
    expect(fmtClock(61_000)).toBe("01:01");
    expect(fmtClock(3_600_000)).toBe("1:00:00");
    expect(fmtClock(-5)).toBe("00:00");
    expect(fmtClock(Number.NaN)).toBe("00:00");
  });
  it("fill thay biến, giữ nguyên biến lạ", () => {
    expect(fill("Còn {t} / {n}", { t: "01:00" })).toBe("Còn 01:00 / {n}");
  });
  it("clip không cắt giữa cặp thay thế", () => {
    expect(clip("abcdef", 4)).toBe("abc…");
    expect(clip("😀😀😀", 2)).toBe("😀…");
    expect(clip("ab", 4)).toBe("ab");
  });
});

describe("ánh xạ mã → khóa i18n: mọi khóa đều tồn tại ở cả vi và en", () => {
  const has = (k: string) => { const kk = k.replace(/^cu\./, ""); return kk in cu.vi && kk in cu.en; };
  it("lý do dừng", () => { for (const r of STOP_REASONS) expect(has(stopKey(r)), r).toBe(true); });
  it("lỗi bắt đầu", () => {
    for (const r of ["disabled", "unsupported", "already-running", "hotkey-unavailable", "helper-failed", "secure-desktop", "invalid"]) { expect(startFailKey(r), r).not.toBe("cu.startFail_unknown"); expect(has(startFailKey(r)), r).toBe(true); }
    expect(startFailKey("lạ")).toBe("cu.startFail_unknown");
    expect(startFailKey(undefined)).toBe("cu.startFail_unknown");
  });
  it("loại hành động, rủi ro, quyết định", () => {
    for (const a of ["screenshot", "move", "click", "drag", "scroll", "type_text", "key", "open_app", "list_windows", "focus_window", "wait", "session", "lạ"]) expect(has(actionKey(a)), a).toBe(true);
    for (const r of ["low", "medium", "high", "blocked", "lạ"]) expect(has(riskKey(r)), r).toBe(true);
    for (const d of ["auto", "approved", "denied", "approval-timeout", "blocked", "error", "rate-limited", "invalid", "paused", "session", "lạ"]) expect(has(decisionKey(d)), d).toBe(true);
  });
  it("lý do hỏi: mã lạ rơi về câu chung, không bao giờ ném lỗi", () => {
    expect(reasonKey("medium")).toBe("cu.reason_medium");
    expect(reasonKey("high:hotkey")).toBe("cu.reason_hotkey");
    expect(reasonKey("high:shell")).toBe("cu.reason_shell");
    expect(reasonKey("high:điều-gì-đó")).toBe("cu.reason_high");
    expect(reasonKey("zzz")).toBe("cu.reason_unknown");
    expect(reasonKey("")).toBe("cu.reason_unknown");
    for (const c of ["medium", "high", "high:hotkey", "high:shell", "high:password", "high:focus-unknown", "high:link", "high:command", "high:uac", "high:exec", "high:data-loss", "x"]) expect(has(reasonKey(c)), c).toBe(true);
    expect(reasonKeys(["high", "high:hotkey", "high:hotkey", "medium"])).toEqual(["cu.reason_hotkey", "cu.reason_medium"]);
    expect(reasonKeys(["high"])).toEqual(["cu.reason_high"]);
  });
});

describe("chế độ overlay", () => {
  it("không có phiên → ẩn; armed/running → pill; stopped → stopped", () => {
    expect(overlayMode(null)).toBe("hidden");
    expect(overlayMode(base(null))).toBe("hidden");
    expect(overlayMode(base(sess({ state: "armed" })))).toBe("pill");
    expect(overlayMode(base(sess()))).toBe("pill");
    expect(overlayMode(base(sess({ state: "stopped", stopReason: "user" })))).toBe("stopped");
  });
  it("paused (có hoặc chưa có thẻ resume) → paused; thẻ action → ask; thẻ propose (kể cả không có phiên) → propose", () => {
    expect(overlayMode(base(sess({ state: "paused", pauseReason: "user-input" })))).toBe("paused");
    expect(overlayMode(base(sess({ state: "paused", prompt: prompt({ kind: "resume" }) })))).toBe("paused");
    expect(overlayMode(base(sess({ prompt: prompt() })))).toBe("ask");
    expect(overlayMode(base(null, { prompt: prompt({ kind: "propose", minutes: 30 }) }))).toBe("propose");
    expect(promptOf(base(null, { prompt: prompt({ kind: "propose" }) }))?.kind).toBe("propose");
  });
  it("chiều cao cửa sổ theo đúng hợp đồng: pill 64, dừng 48, tạm dừng 52, đề xuất 80, duyệt 200", () => {
    expect([OVERLAY_HEIGHT.pill, OVERLAY_HEIGHT.stopped, OVERLAY_HEIGHT.paused, OVERLAY_HEIGHT.propose, OVERLAY_HEIGHT.ask]).toEqual([64, 48, 52, 80, 200]);
  });
  it("đếm ngược thẻ: làm tròn lên, không âm", () => {
    expect(promptSecondsLeft(prompt({ expiresAt: 10_500 }), 10_000)).toBe(1);
    expect(promptSecondsLeft(prompt({ expiresAt: 5_000 }), 10_000)).toBe(0);
    expect(promptSecondsLeft(null, 0)).toBe(0);
  });
  it("Cho phép chỉ sẵn sàng sau 700 ms", () => {
    expect(APPROVE_DELAY_MS).toBe(700);
    expect(approveReady(null, 5000)).toBe(false);
    expect(approveReady(1000, 1699)).toBe(false);
    expect(approveReady(1000, 1700)).toBe(true);
  });
});

describe("makeCuT", () => {
  it("tra vi/en, rơi về vi rồi chính khóa", () => {
    expect(makeCuT("en")("cu.ovStop")).toBe("Stop");
    expect(makeCuT("vi")("cu.ovStop")).toBe("Dừng");
    expect(makeCuT("fr")("cu.ovStop")).toBe("Dừng");
    expect(makeCuT("en")("cu.khongCo")).toBe("cu.khongCo");
  });
});

const _s: CuStatusView | null = null; void _s;
