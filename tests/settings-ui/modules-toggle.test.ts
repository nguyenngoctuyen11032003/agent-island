import { describe, expect, it } from "vitest";
import { DEFAULTS } from "../../src/main/settings";
import { MODULES, moduleOn } from "../../src/renderer/settings-modules";
import { MOD_HUES } from "../../src/renderer/settings-hues";

describe("A6-04: mọi module trong DEFAULTS.modules đều có công tắc trong Cài đặt", () => {
  const ids = Object.keys(DEFAULTS.modules);
  it("mỗi module có mục với nhãn và mô tả vi + en", () => {
    for (const id of ids) {
      const m = MODULES.find((x) => x.id === id);
      expect(m, id).toBeDefined();
      for (const l of ["vi", "en"] as const) { expect(m![l].trim(), `${id}.${l}`).not.toBe(""); expect(m!.desc[l].trim(), `${id}.desc.${l}`).not.toBe(""); }
    }
  });
  it("có biểu tượng riêng", () => { for (const id of ["audio", "chips", "study", "inbox", "profile", "game", "liveactivity"]) expect(MOD_HUES[id], id).toBeDefined(); });
  it("giữ mặc định hiện tại khi khóa chưa có", () => {
    for (const id of ids) expect(moduleOn({}, id), id).toBe(DEFAULTS.modules[id]);
    expect(moduleOn({ audio: true }, "audio")).toBe(true);
    expect(moduleOn({ game: false }, "game")).toBe(false);
  });
});
