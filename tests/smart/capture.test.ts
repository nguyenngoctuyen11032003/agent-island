import { describe, expect, it } from "vitest";
import { CAPTURE_TOOLS, captureSources, captureToolOf, procNameSet } from "../../src/core/smart-capture";
import { applyCaptureKey, GAMEREC_MAX_MS, KEY_HOLD_MS, keyEvidenceActive, keyEvidenceExpiry, NO_KEY_EVIDENCE, parseKeyLine } from "../../src/core/smart-keys";
import { applyOverride, DEFAULT_SMART_SETTINGS, normalizeSmartApp, overrideFor, sanitizeOverrides } from "../../src/core/smart-settings";
import { parseTasklistCsv } from "../../src/adapters/process-watch";

describe("công cụ chụp/quay", () => {
  it("danh sách không trùng tên tiến trình, tên chuẩn hóa (chữ thường, không .exe)", () => {
    const all = CAPTURE_TOOLS.flatMap((t) => t.exes);
    expect(new Set(all).size).toBe(all.length);
    for (const e of all) expect(e).toBe(e.toLowerCase().replace(/\.exe$/, ""));
  });
  it("nhận ra OBS/Snipping/Game Bar/ShareX dù viết hoa và có .exe", () => {
    expect(captureToolOf("OBS64.exe")?.id).toBe("obs");
    expect(captureToolOf("SnippingTool.exe")?.id).toBe("snipping");
    expect(captureToolOf("ScreenClippingHost")?.id).toBe("clip-overlay");
    expect(captureToolOf("GameBar.exe")?.id).toBe("gamebar");
    expect(captureToolOf("ShareX.exe")?.id).toBe("sharex");
    expect(captureToolOf("notepad")).toBeUndefined();
  });
  it("tiến trình quay (process) tính khi đang chạy; công cụ chụp thường trú (foreground) KHÔNG tính chỉ vì đang chạy", () => {
    const procs = procNameSet(["obs64.exe", "ShareX.exe", "GameBar.exe", "svchost.exe"]);
    expect(procs.has("svchost")).toBe(false); // chỉ giữ công cụ đã biết (không giữ danh sách tiến trình người dùng)
    expect(captureSources(procs, "").map((s) => s.id)).toEqual(["obs"]);
  });
  it("cửa sổ tiền cảnh là công cụ chụp thì tính", () => {
    expect(captureSources(new Set(), "snippingtool").map((s) => [s.id, s.how])).toEqual([["snipping", "foreground"]]);
    expect(captureSources(null, "ShareX").map((s) => s.id)).toEqual(["sharex"]);
  });
  it("ghi đè normal cho công cụ → bỏ qua công cụ đó", () => {
    const ov = [{ app: "obs64", mode: "normal" as const }];
    expect(captureSources(new Set(["obs64"]), "", ov)).toEqual([]);
  });
  it("procs null (chưa đọc được) không gây lỗi", () => {
    expect(captureSources(null, "")).toEqual([]);
  });
  it("parse tasklist thật (CSV) → chỉ ra công cụ đã biết", () => {
    const csv = '"System Idle Process","0","Services","0","8 K"\r\n"obs64.exe","1234","Console","1","200,000 K"\r\n"ScreenClippingHost.exe","99","Console","1","40,000 K"\r\nhỏng\r\n';
    expect([...procNameSet(parseTasklistCsv(csv).map((p) => p.name))].sort()).toEqual(["obs64", "screenclippinghost"]);
  });
});

describe("phím chụp", () => {
  it("parse dòng từ tiến trình nghe phím; dòng lạ bị bỏ", () => {
    expect(parseKeyLine("prtsc 123456")).toEqual({ kind: "prtsc", t: 123456 });
    expect(parseKeyLine("winshifts 7\r")).toEqual({ kind: "winshifts", t: 7 });
    expect(parseKeyLine("gamerec 1")).toEqual({ kind: "gamerec", t: 1 });
    for (const bad of ["", "R", "x 1", "prtsc", "prtsc -1", "prtsc 1 2", "PRTSC 1", "d 5"]) expect(parseKeyLine(bad)).toBeNull();
  });
  it("PrtSc/Win+Shift+S giữ bằng chứng đúng thời hạn rồi hết", () => {
    const e = applyCaptureKey(NO_KEY_EVIDENCE, "prtsc", 1000);
    expect(keyEvidenceActive(e, 1000 + KEY_HOLD_MS.prtsc - 1)).toBe(true);
    expect(keyEvidenceActive(e, 1000 + KEY_HOLD_MS.prtsc)).toBe(false);
    expect(keyEvidenceExpiry(e, 1500)).toBe(1000 + KEY_HOLD_MS.prtsc);
    expect(keyEvidenceExpiry(e, 1000 + KEY_HOLD_MS.prtsc)).toBeNull();
  });
  it("hai phím liền nhau: thời hạn là mốc muộn hơn, không bị rút ngắn", () => {
    let e = applyCaptureKey(NO_KEY_EVIDENCE, "winshifts", 0);
    e = applyCaptureKey(e, "prtsc", 100);
    expect(e.until).toBe(Math.max(KEY_HOLD_MS.winshifts, 100 + KEY_HOLD_MS.prtsc));
  });
  it("Win+Alt+R bật/tắt theo số lần bấm, và tự hết sau GAMEREC_MAX_MS", () => {
    let e = applyCaptureKey(NO_KEY_EVIDENCE, "gamerec", 0);
    expect(e.recording).toBe(true);
    expect(keyEvidenceActive(e, 60 * 60_000)).toBe(true);
    expect(keyEvidenceActive(e, GAMEREC_MAX_MS)).toBe(false);
    e = applyCaptureKey(e, "gamerec", 10_000);
    expect(e.recording).toBe(false);
  });
});

describe("cài đặt Island thông minh", () => {
  it("mặc định: tự ẩn khi chụp TẮT (người dùng tự bật, kiểu protect), orb khi game, orb khi trợ lý bỏ ghim", () => {
    expect(DEFAULT_SMART_SETTINGS).toMatchObject({ enabled: true, hideOnCapture: false, captureAction: "protect", orbOnGame: true, orbOnAssistantUnpinned: true, overrides: [] });
  });
  it("normalizeSmartApp: bỏ đường dẫn/.exe, chữ thường, chặn ký tự lạ", () => {
    expect(normalizeSmartApp("C:\\Games\\Foo\\Foo.EXE")).toBe("foo");
    expect(normalizeSmartApp("  Code  ")).toBe("code");
    for (const bad of ["", "../", "a\u0000b", "<script>", 5, null, "x".repeat(65)]) expect(normalizeSmartApp(bad)).toBe("");
  });
  it("sanitizeOverrides: loại mục sai/trùng, tối đa 100", () => {
    const list = sanitizeOverrides([{ app: "A.exe", mode: "orb" }, { app: "a", mode: "hidden" }, { app: "b", mode: "auto" }, { app: "", mode: "orb" }, 3, null, { app: "c", mode: "normal" }]);
    expect(list).toEqual([{ app: "a", mode: "hidden" }, { app: "c", mode: "normal" }]);
    const many = sanitizeOverrides(Array.from({ length: 300 }, (_, i) => ({ app: `app${i}`, mode: "orb" })));
    expect(many).toHaveLength(100);
    expect(many.at(-1)!.app).toBe("app299");
  });
  it("applyOverride: đặt, đổi, xóa bằng auto, từ chối tham số sai", () => {
    let l = applyOverride([], "Foo.exe", "orb")!;
    expect(l).toEqual([{ app: "foo", mode: "orb" }]);
    l = applyOverride(l, "foo", "hidden")!;
    expect(l).toEqual([{ app: "foo", mode: "hidden" }]);
    expect(overrideFor(l, "FOO.exe")).toBe("hidden");
    expect(applyOverride(l, "foo", "auto")).toEqual([]);
    expect(applyOverride(l, "", "orb")).toBeNull();
    expect(applyOverride(l, "foo", "weird")).toBeNull();
    expect(applyOverride(l, 5, "orb")).toBeNull();
  });
});
