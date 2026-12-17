import { describe, expect, it } from "vitest";
import { isFocusing, normalizeApp, normalizeAppList, shouldSuppressNotification, wantsGlobalMute } from "../../src/core/focus-block";
import { DEFAULT_FOCUS_SETTINGS } from "../../src/core/m8-types";

const S = { ...DEFAULT_FOCUS_SETTINGS };
const focusing = (apps: string[]) => ({ phase: "focus" as const, blockedApps: apps });

describe("normalizeApp", () => {
  it("chữ thường, bỏ .exe, bỏ đường dẫn, bỏ khoảng trắng", () => {
    expect(normalizeApp("Slack.EXE")).toBe("slack");
    expect(normalizeApp("  slack ")).toBe("slack");
    expect(normalizeApp("C:\\Users\\a\\AppData\\Slack\\slack.exe")).toBe("slack");
    expect(normalizeApp("/opt/zalo")).toBe("zalo");
  });
  it("không phải chuỗi / rỗng → rỗng", () => {
    expect(normalizeApp(undefined)).toBe("");
    expect(normalizeApp(42)).toBe("");
    expect(normalizeApp("   ")).toBe("");
  });
  it("danh sách: bỏ rỗng, bỏ trùng, giữ thứ tự, tối đa 64", () => {
    expect(normalizeAppList(["Slack.exe", "slack", "", "Zalo", 3])).toEqual(["slack", "zalo"]);
    expect(normalizeAppList("x")).toEqual([]);
    expect(normalizeAppList(Array.from({ length: 100 }, (_, i) => `a${i}`))).toHaveLength(64);
  });
});

describe("shouldSuppressNotification", () => {
  it("chặn khi đang focus và ứng dụng nằm trong danh sách (có/không .exe, hoa thường)", () => {
    expect(shouldSuppressNotification(focusing(["slack.exe"]), S, "Slack")).toBe(true);
    expect(shouldSuppressNotification(focusing(["slack"]), S, "SLACK.EXE")).toBe(true);
    expect(shouldSuppressNotification(focusing(["Slack.exe"]), S, "slack.exe")).toBe(true);
  });
  it("không khớp một phần (teams ≠ steams)", () => {
    expect(shouldSuppressNotification(focusing(["teams"]), S, "steams")).toBe(false);
    expect(shouldSuppressNotification(focusing(["teams"]), S, "ms-teams")).toBe(false);
  });
  it("mặc định danh sách rỗng: không chặn gì", () => {
    expect(S.blockApps).toEqual([]);
    expect(shouldSuppressNotification(focusing([]), S, "slack")).toBe(false);
    expect(shouldSuppressNotification({ phase: "focus" }, S, "slack")).toBe(false);
  });
  it("chỉ chặn trong pha focus: nghỉ/idle thì không", () => {
    expect(shouldSuppressNotification({ phase: "break", blockedApps: ["slack"] }, S, "slack")).toBe(false);
    expect(shouldSuppressNotification({ phase: "idle", blockedApps: ["slack"] }, S, "slack")).toBe(false);
  });
  it("tắt tính năng → không chặn", () => {
    expect(shouldSuppressNotification(focusing(["slack"]), { ...S, enabled: false }, "slack")).toBe(false);
  });
  it("không có blockedApps trong state thì dùng settings.blockApps", () => {
    expect(shouldSuppressNotification({ phase: "focus" }, { ...S, blockApps: ["zalo.exe"] }, "Zalo")).toBe(true);
  });
  it("blockedApps theo phiên (rỗng) thắng settings", () => {
    expect(shouldSuppressNotification(focusing([]), { ...S, blockApps: ["zalo"] }, "zalo")).toBe(false);
  });
  it("nguồn thiếu/rỗng/không hợp lệ không bao giờ khớp mục rỗng", () => {
    expect(shouldSuppressNotification(focusing(["", "slack"]), S, undefined)).toBe(false);
    expect(shouldSuppressNotification(focusing(["", "slack"]), S, "")).toBe(false);
    expect(shouldSuppressNotification(focusing(["slack"]), S, null)).toBe(false);
  });
  it("nhiều ứng viên (tên hiển thị + AUMID): khớp nếu một trong số đó trùng", () => {
    expect(shouldSuppressNotification(focusing(["slack"]), S, ["com.squirrel.slack.slack", "Slack"])).toBe(true);
    expect(shouldSuppressNotification(focusing(["slack"]), S, ["Teams", "Outlook"])).toBe(false);
  });
  it("hàm thuần: không sửa state/settings truyền vào", () => {
    const st = Object.freeze(focusing(["slack"]));
    expect(() => shouldSuppressNotification(st, Object.freeze({ ...S }), "slack")).not.toThrow();
  });
});

describe("chỉ báo đang focus + Không làm phiền chung", () => {
  it("isFocusing chỉ đúng với pha focus", () => {
    expect(isFocusing({ phase: "focus" })).toBe(true);
    expect(isFocusing({ phase: "break" })).toBe(false);
    expect(isFocusing({ phase: "idle" })).toBe(false);
  });
  it("wantsGlobalMute theo muteNotifications", () => {
    expect(wantsGlobalMute({ phase: "focus" }, S)).toBe(true);
    expect(wantsGlobalMute({ phase: "focus" }, { muteNotifications: false })).toBe(false);
    expect(wantsGlobalMute({ phase: "break" }, S)).toBe(false);
  });
});
