import { describe, expect, it } from "vitest";
import { tab } from "../../src/renderer/settings-tabs/controls";
import fragment from "../../src/main/settings-fragments/controls";
import controlsI18n from "../../src/renderer/i18n/controls";

describe("trang Cài đặt controls", () => {
  it("khai báo tab đúng id và có component", () => {
    expect(tab?.id).toBe("controls");
    expect(typeof tab?.Component).toBe("function");
  });
  it("mọi khoá i18n trang dùng đều có ở cả vi và en", () => {
    const keys = ["settingsTitle", "mirror", "title", "setMirrorFlip", "setMirrorFlipDesc", "setWifiScan", "setWifiScanDesc", "setAppVolumes", "setAppVolumesDesc", "setPrivacy", "reason-module-off"];
    const ns = controlsI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };
    for (const k of keys) { expect(ns.vi[k], `vi.${k}`).toBeTruthy(); expect(ns.en[k], `en.${k}`).toBeTruthy(); }
  });
  it("mặc định trang khớp mặc định fragment", () => {
    expect(fragment.defaults).toEqual({ mirrorFlip: true, wifiScan: true, appVolumes: true });
  });
});
