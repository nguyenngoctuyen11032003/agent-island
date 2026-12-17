// M10 / 14.6: quyền trình duyệt mặc định từ chối; điều hướng/mở liên kết ngoài.
import { describe, expect, it } from "vitest";
import { ALLOWED_PERMISSIONS, createDownloadGate, decidePermission, roleFromUrl, type PermissionQuery } from "../../src/main/security/session-policy";
import { decideNavigation, decideSubframeNavigation, EXTERNAL_SCHEMES, isSafeExternalUrl } from "../../src/main/security/nav-policy";
import type { TrustContext } from "../../src/main/security/sender-trust";

const ROOT = "file:///C:/App/resources/app.asar/dist/renderer/";
const ctx: TrustContext = { appRootUrl: ROOT, dev: false, caseInsensitivePaths: true };
const q = (o: Partial<PermissionQuery>): PermissionQuery => ({ permission: "media", role: "island", requestingUrl: ROOT + "index.html", mediaTypes: ["audio"], controlsOn: false, isMainFrame: true, ...o });

describe("decidePermission: mặc định từ chối", () => {
  it("quyền mà app cần: micro (island, Cài đặt), clipboard ghi (island, Cài đặt)", () => {
    expect(decidePermission(q({}), ctx)).toBe(true);
    expect(decidePermission(q({ role: "settings", requestingUrl: ROOT + "settings.html" }), ctx)).toBe(true);
    expect(decidePermission(q({ permission: "clipboard-sanitized-write", mediaTypes: undefined }), ctx)).toBe(true);
    expect(decidePermission(q({ permission: "clipboard-sanitized-write", role: "settings", mediaTypes: undefined }), ctx)).toBe(true);
  });

  it("camera: chỉ island và chỉ khi module Điều khiển bật", () => {
    expect(decidePermission(q({ mediaTypes: ["video"] }), ctx)).toBe(false);
    expect(decidePermission(q({ mediaTypes: ["video"], controlsOn: true }), ctx)).toBe(true);
    expect(decidePermission(q({ mediaTypes: ["audio", "video"], controlsOn: true, role: "settings" }), ctx)).toBe(false);
  });

  it("mọi quyền khác bị từ chối (kể cả từ trang của app)", () => {
    for (const p of ["clipboard-read", "geolocation", "notifications", "midi", "midiSysex", "display-capture", "fullscreen", "openExternal", "pointerLock", "hid", "serial", "usb", "bluetooth", "window-management", "top-level-storage-access", "idle-detection", "persistent-storage", "unknown", "", "MEDIA", "media "]) {
      expect(decidePermission(q({ permission: p }), ctx), p).toBe(false);
    }
  });

  it("từ chối khi trang yêu cầu KHÔNG phải trang của app (file ngoài, https, about:blank, data:)", () => {
    for (const u of ["file:///C:/evil.html", "https://evil.example/", "about:blank", "data:text/html,x", undefined, "http://localhost:5173/"]) {
      expect(decidePermission(q({ requestingUrl: u }), ctx), String(u)).toBe(false);
    }
  });

  it("từ chối cửa sổ không phải island/settings (launcher, lạ) và khung không phải khung chính", () => {
    expect(decidePermission(q({ role: "launcher", requestingUrl: ROOT + "launcher.html" }), ctx)).toBe(false);
    expect(decidePermission(q({ role: "other" }), ctx)).toBe(false);
    expect(decidePermission(q({ isMainFrame: false }), ctx)).toBe(false);
    expect(decidePermission(q({ isMainFrame: undefined }), ctx)).toBe(false);
  });

  it("danh sách quyền được cấp là đóng và nhỏ", () => {
    expect([...ALLOWED_PERMISSIONS]).toEqual(["media", "clipboard-sanitized-write"]);
  });

  it("roleFromUrl theo tên trang", () => {
    expect(roleFromUrl(ROOT + "index.html")).toBe("island");
    expect(roleFromUrl(ROOT + "settings.html#welcome")).toBe("settings");
    expect(roleFromUrl(ROOT + "launcher.html")).toBe("launcher");
    expect(roleFromUrl("https://evil/x.html")).toBe("other");
    expect(roleFromUrl(undefined)).toBe("other");
  });
});

describe("tải xuống: chỉ khi do app khởi tạo", () => {
  it("mặc định hủy; cho một lần đúng URL do app đăng ký; hết hạn thì hủy", () => {
    const g = createDownloadGate();
    expect(g.take("https://evil.example/a.exe", 1000)).toBe(false);
    g.allow("https://ok.example/a.zip", 1000);
    expect(g.take("https://evil.example/a.exe", 1001)).toBe(false);
    expect(g.take("https://ok.example/a.zip", 1002)).toBe(true);
    expect(g.take("https://ok.example/a.zip", 1003)).toBe(false); // dùng một lần
    g.allow("https://ok.example/b.zip", 1000);
    expect(g.take("https://ok.example/b.zip", 1000 + 31_000)).toBe(false); // quá 30 s
  });
});

describe("isSafeExternalUrl: chỉ https cho dữ liệu không tin", () => {
  it("cho https; từ chối file:, javascript:, data:, vbscript:, ms-*:, tên lạ, http (mặc định)", () => {
    expect(EXTERNAL_SCHEMES).toEqual(["https:"]);
    expect(isSafeExternalUrl("https://example.com/a?b=1#c")).toBe(true);
    for (const u of ["file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "data:text/html,x", "vbscript:x", "ms-settings:privacy", "ms-msdt:/id", "search-ms:query=x", "calculator:", "steam://run/1", "cmd:/c calc", "ftp://x/y", "http://example.com/", "//example.com/", "example.com", "", "\\\\evil\\share\\x", "C:\\Windows\\notepad.exe", "island://open/x"]) {
      expect(isSafeExternalUrl(u), u).toBe(false);
    }
  });
  it("từ chối thông tin đăng nhập, ký tự điều khiển, khoảng trắng bao quanh, quá dài, không phải chuỗi", () => {
    expect(isSafeExternalUrl("https://user:pw@example.com/")).toBe(false);
    expect(isSafeExternalUrl("https://example.com/\r\nHost: evil")).toBe(false);
    expect(isSafeExternalUrl("https://example.com/\u0000")).toBe(false);
    expect(isSafeExternalUrl(" https://example.com/")).toBe(false);
    expect(isSafeExternalUrl("https://example.com/" + "a".repeat(3000))).toBe(false);
    for (const v of [undefined, null, 1, {}, []]) expect(isSafeExternalUrl(v)).toBe(false);
  });
  it("tùy chọn tường minh: http hoặc mailto khi nơi gọi cần", () => {
    expect(isSafeExternalUrl("http://example.com/", { allowHttp: true })).toBe(true);
    expect(isSafeExternalUrl("mailto:a@b.co?subject=x", { schemes: ["https:", "mailto:"] })).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)", { schemes: ["https:", "mailto:"], allowHttp: true })).toBe(false);
  });
});

describe("decideNavigation: cửa sổ app không rời trang của app", () => {
  const cur = ROOT + "index.html";
  it("cho tải lại/đổi hash/trang khác của app", () => {
    expect(decideNavigation(cur, cur, ctx)).toBe("allow");
    expect(decideNavigation(cur + "#/x", cur, ctx)).toBe("allow");
    expect(decideNavigation(ROOT + "settings.html", cur, ctx)).toBe("allow");
  });
  it("chặn mọi đích ngoài app (thả liên kết/tệp, redirect)", () => {
    for (const u of ["https://evil.example/", "file:///C:/evil.html", "file:///C:/Users/x/Desktop/a.html", "about:blank", "javascript:alert(1)", "data:text/html,x", "http://localhost:5173/index.html", "blob:file:///x"]) {
      expect(decideNavigation(u, cur, ctx), u).toBe("deny");
    }
  });
  it("khung con: từ chối tất cả", () => { expect(decideSubframeNavigation()).toBe("deny"); });
});
