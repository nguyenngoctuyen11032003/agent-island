import { describe, expect, it } from "vitest";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";
import { FEATURE_EXPORT } from "../../src/core/settings-export";
import { normalizeUi } from "../../src/renderer/design/apply";
import uiFragment from "../../src/main/settings-fragments/ui";
import dict from "../../src/renderer/settings-tabs/appearance-i18n";

describe("công tắc venom", () => {
  it("mặc định tắt", () => expect(DEFAULT_UI_SETTINGS.venom).toBe(false));
  it("main giữ giá trị khi lưu, giá trị rác rơi về giá trị cũ", () => {
    expect(uiFragment.validate({ ...DEFAULT_UI_SETTINGS, venom: true }, DEFAULT_UI_SETTINGS).venom).toBe(true);
    expect(uiFragment.validate({ ...DEFAULT_UI_SETTINGS, venom: "yes" }, { ...DEFAULT_UI_SETTINGS, venom: true }).venom).toBe(true);
  });
  it("đảo giữ giá trị khi chuẩn hóa", () => {
    expect(normalizeUi({ venom: true }).venom).toBe(true);
    expect(normalizeUi({ venom: 1 }).venom).toBe(false);
    expect(normalizeUi(undefined).venom).toBe(false);
  });
  it("được xuất, nhập", () => expect(FEATURE_EXPORT.ui).toContain("venom"));
  it("chữ hiển thị đúng như spec, đủ hai ngôn ngữ", () => {
    expect(dict.vi.venom).toBe("Hiệu ứng Venom");
    expect(dict.vi.venomD).toBe("Sợi nhớt vươn theo con trỏ khi chuột lại gần đảo thu nhỏ. Tạm ẩn khi pin dưới 30%, khi tiết kiệm pin để “Luôn bật” hoặc khi giảm chuyển động. Mặc định tắt.");
    expect(dict.en.venom).toBe("Venom effect");
    expect(dict.en.venomD).toBe("Gooey strands reach for the pointer when it comes near the collapsed island. Paused below 30% battery, with battery saver set to always on, or with reduced motion. Off by default.");
  });
});
