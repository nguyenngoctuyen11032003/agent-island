// Rà soát Cài đặt: nút "Đặt lại mục này" chỉ được đụng đúng thứ người dùng thấy trong mục đó, không đụng dữ liệu/đường dẫn; sao lưu không bỏ sót âm thầm.
import { describe, expect, it } from "vitest";
import { exportConfig, FEATURE_EXPORT, resetAll, resetSection, type SettingsLike } from "../../src/core/settings-export";
import { DEFAULTS } from "../../src/main/settings";
import { FRAGMENTS, loadFeatures } from "../../src/main/settings-fragments";

const ENV = { defaults: DEFAULTS as never, fragments: FRAGMENTS as never };
const make = (top: Record<string, unknown> = {}, features: Record<string, Record<string, unknown>> = {}, modules: Record<string, boolean> = {}): SettingsLike => {
  const s = structuredClone({ ...DEFAULTS, features: loadFeatures(undefined) }) as unknown as SettingsLike & { modules: Record<string, boolean>; features: Record<string, Record<string, unknown>> };
  Object.assign(s, top); Object.assign(s.modules, modules);
  for (const [ns, v] of Object.entries(features)) Object.assign(s.features[ns]!, v);
  return s;
};

describe("phạm vi của nút Đặt lại", () => {
  it("Đồng hồ tập trung: đặt lại cả tùy chọn phiên tập trung, không tắt Ghi chú hay Clipboard", () => {
    const r = resetSection("timer", make({ focusMinutes: 50 }, { focus: { autoBreak: true, dailyGoalMin: 5 } }, { notes: false, clipboard: true }), ENV);
    expect(r.changed.sort()).toEqual(["features.focus.autoBreak", "features.focus.dailyGoalMin", "focusMinutes"]);
  });
  it("Chung: đặt lại thứ có trên trang Chung, không đụng thứ nằm ở Giao diện / Riêng tư", () => {
    const r = resetSection("general", make({ powerSaver: "on", openOnHover: false, passThrough: true, shelfKeep: false, hiddenTabs: ["notes"] }, { startup: { delaySec: 40 } }), ENV);
    expect(r.changed.sort()).toEqual(["features.startup.delaySec", "powerSaver"]);
  });
  it("Giao diện: gồm cách dùng, tab, vị trí, vùng rê chuột và cử chỉ", () => {
    const r = resetSection("appearance", make({ openOnHover: false, passThrough: true, hiddenTabs: ["notes"] }, { ui: { bubbles: true, venom: true, placement: { align: "left", offsetX: 1, offsetY: 1, avoidNotch: true, pushWindows: false }, focusHotkey: "Ctrl+Alt+F" } }), ENV);
    expect(r.changed).toEqual(expect.arrayContaining(["openOnHover", "passThrough", "hiddenTabs", "features.ui.bubbles", "features.ui.venom", "features.ui.placement"]));
    expect(r.changed).not.toContain("features.ui.focusHotkey");
  });
  it("Phím tắt gồm Ctrl hai lần; Riêng tư gồm Kệ và hai tùy chọn riêng tư", () => {
    expect(resetSection("hotkeys", make({ doubleCtrl: !DEFAULTS.doubleCtrl }), ENV).changed).toEqual(["doubleCtrl"]);
    expect(resetSection("privacy", make({ shelfKeep: false }, { priv: { otpTtlMin: 9, maskOnShare: false } }), ENV).changed.sort()).toEqual(["features.priv.maskOnShare", "features.priv.otpTtlMin", "shelfKeep"]);
  });
  it("Hiệu năng máy (mục advanced): chỉ ngưỡng CPU/RAM và công tắc của nó, không âm thầm đổi thứ khác", () => {
    const r = resetSection("advanced", make({ cpuThreshold: 60, ramThreshold: 70, powerSaver: "on", doubleCtrl: !DEFAULTS.doubleCtrl }, { updates: { allowPrerelease: true } }, { updater: true, calls: false }), ENV);
    expect(r.changed.sort()).toEqual(["cpuThreshold", "ramThreshold"]);
  });
});

describe("Đặt lại tất cả giữ đường dẫn và dữ liệu người dùng", () => {
  it("thư mục ghi chú/xuất/ảnh chụp/chỉ mục và độ lệch lời bài hát còn nguyên", () => {
    const features = {
      notes: { dir: "D:\\Ghi chú", exportDir: "D:\\Xuất", autoTagApp: false }, lnc: { folders: ["D:\\Tài liệu"], frecency: false },
      quick: { shotDir: "D:\\Ảnh", enabled: ["units"] }, ent: { media: { autoPrimary: false, tintFromCover: true, lyricsOffsets: { bai: 500 } }, movie: { summaryOnPause: true } },
    };
    const p = resetAll(make({}, features), ENV).patch.features as Record<string, Record<string, unknown>>;
    expect(p.notes).toEqual({ autoTagApp: true });
    expect(p.lnc).toEqual({ frecency: true });
    expect(p.quick).toEqual({ enabled: [] });
    expect((p.ent!.media as Record<string, unknown>)).toEqual({ autoPrimary: true, tintFromCover: true, lyricsOffsets: { bai: 500 } });
  });
  it("không tắt lịch sử clipboard: tắt là xóa các mục đã lưu, nên phải do người dùng tự tắt", () => {
    const r = resetAll(make({}, { clip: { enabled: true, persist: true, ttlMinutes: 60 } }), ENV);
    expect(r.changed.filter((c) => c.startsWith("features.clip."))).toEqual(["features.clip.ttlMinutes"]);
  });
});

describe("sao lưu", () => {
  /** Namespace cố ý không xuất trọn: phải ghi lý do. */
  const NOT_EXPORTED: Record<string, string> = {
    pairing: "thiết bị ghép đôi, khóa", cu: "quyền điều khiển máy: phải tự bật trên từng máy", work: "quyền làm việc của trợ lý: phải tự bật trên từng máy",
  };
  it("mọi mảnh cài đặt hoặc có trong tệp xuất, hoặc có lý do rõ ràng", () => {
    for (const f of FRAGMENTS) expect(!!FEATURE_EXPORT[f.ns]?.length !== f.ns in NOT_EXPORTED, f.ns).toBe(true);
  });
  it("tùy chọn công cụ đi theo tệp xuất; đường dẫn và công tắc ghi clipboard thì không", () => {
    const out = exportConfig(make({}, { focus: { dailyGoalMin: 45 }, lnc: { folders: ["D:\\x"], frecency: false }, notes: { dir: "D:\\n", autoTagApp: false }, clip: { enabled: true, persist: true, ttlMinutes: 60 }, quick: { enabled: ["units"], shotDir: "D:\\a" } }), ENV, 0).data.features as Record<string, Record<string, unknown>>;
    expect(out.focus).toMatchObject({ dailyGoalMin: 45 });
    expect(out.quick).toMatchObject({ enabled: ["units"] });
    expect(out.clip).toMatchObject({ ttlMinutes: 60 });
    for (const [ns, k] of [["lnc", "folders"], ["notes", "dir"], ["clip", "enabled"], ["clip", "persist"], ["quick", "shotDir"]] as const) expect(out[ns], `${ns}.${k}`).not.toHaveProperty(k);
  });
});
