import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { aumidOfRoutes, ICON_KEY, iconKeyOf, showsAppName, validAumid } from "../../src/core/app-identity";

const PWA = "Chrome._crx_pommaclcbflboakcipcmmndhcj";

describe("iconKeyOf", () => {
  it("16 ký tự hex đầu của sha256(AUMID chữ thường): ổn định, không phân biệt hoa thường, không lộ AUMID", () => {
    const k = iconKeyOf("longpk.unikey.win8");
    expect(k).toBe(createHash("sha256").update("longpk.unikey.win8").digest("hex").slice(0, 16));
    expect(iconKeyOf("LongPK.UniKey.Win8")).toBe(k);
    expect(ICON_KEY.test(k)).toBe(true);
    expect(iconKeyOf(PWA)).not.toBe(k);
  });
});

describe("aumidOfRoutes", () => {
  it("lấy phần sau '|' của đường windows-toast; dùng routes[] vì kênh hạng cao hơn thay route khi gộp", () => {
    expect(aumidOfRoutes("windows-toast|Zalo.App", ["windows-toast|Zalo.App"])).toBe("Zalo.App");
    expect(aumidOfRoutes("gmail:acc_1|x", ["gmail:acc_1|x", `windows-toast|${PWA}`])).toBe(PWA);
    expect(aumidOfRoutes(`windows-toast|${PWA}`)).toBe(PWA);
  });
  it("không phải toast, toast không có AppInfo, hay AUMID không an toàn: không có", () => {
    expect(aumidOfRoutes("agent", ["agent"])).toBeUndefined();
    expect(aumidOfRoutes("windows-toast", ["windows-toast"])).toBeUndefined();
    expect(aumidOfRoutes("calendar|abc", ["calendar|abc"])).toBeUndefined();
    expect(aumidOfRoutes("windows-toast|https://evil", [])).toBeUndefined();
    expect(aumidOfRoutes("windows-toast|..\\cmd.exe", [])).toBeUndefined();
  });
});

describe("showsAppName", () => {
  it("app lạ và ứng dụng web cài từ trình duyệt dùng tên thật của app; nguồn đã biết giữ nhãn cũ", () => {
    expect(showsAppName("app:unikeynt", "longpk.unikey.win8")).toBe(true);
    expect(showsAppName("browser", PWA)).toBe(true);
    expect(showsAppName("browser", "Chrome")).toBe(false);
    expect(showsAppName("zalo", "com.vng.zalo")).toBe(false);
    expect(showsAppName("gmail", PWA)).toBe(false);
  });
});

describe("validAumid", () => {
  it("giữ nguyên độ chặt cũ (cũng chặn notifOpen)", () => {
    expect(validAumid("Microsoft.ScreenSketch_8wekyb3d8bbwe!App")).toBe(true);
    expect(validAumid("a b")).toBe(false);
    expect(validAumid("https://evil")).toBe(false);
    expect(validAumid("x".repeat(257))).toBe(false);
  });
});
