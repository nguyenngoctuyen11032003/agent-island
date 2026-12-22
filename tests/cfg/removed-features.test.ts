import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Cấu hình của bản cũ còn giữ khóa của các tính năng đã xóa (game, học tập, chip, Live Activity, âm thanh, gương):
// phải nạp được, giữ nguyên lựa chọn còn dùng và không lỗi khi nhập tệp cấu hình cũ.
const dir = mkdtempSync(join(tmpdir(), "island-removed-"));
vi.mock("../../src/main/paths", async (orig) => {
  const real = await orig<typeof import("../../src/main/paths")>();
  const { join: j } = await import("node:path");
  return { ...real, get DATA_DIR() { return dir; }, get CONFIG_FILE() { return j(dir, "config.json"); } };
});

const OLD_MODULES = { agents: true, pomodoro: false, controls: true, audio: true, game: true, chips: true, study: true, liveactivity: true };
const OLD_FEATURES = {
  ent: {
    media: { autoPrimary: false, tintFromCover: false, visualizer: true, lyricsOffsets: { abc: 500 } },
    audio: { allowDeviceSwitch: true },
    game: { hud: true, breaks: { water: { enabled: true, everyMin: 30 } } },
    movie: { summaryOnPause: true },
    chips: { downloads: true, downloadsDir: "D:\\Tai" },
    study: { subjects: [{ id: "toan", name: "Toán" }] },
  },
  controls: { mirrorFlip: true },
  la: { enabled: true, allow: ["x"] },
};
const OLD = { language: "en", hiddenTabs: ["study", "liveact"], tabOrder: ["study", "notes"], modules: OLD_MODULES, features: OLD_FEATURES };

describe("cấu hình cũ có khóa của tính năng đã xóa", () => {
  it("loadSettings: nạp được, giữ lựa chọn còn dùng", async () => {
    const { loadSettings, DEFAULTS } = await import("../../src/main/settings");
    writeFileSync(join(dir, "config.json"), JSON.stringify(OLD));
    const s = loadSettings();
    expect(s.language).toBe("en");
    expect(s.modules).toMatchObject({ agents: true, pomodoro: false, controls: true });
    const ent = (s.features as unknown as Record<string, unknown>).ent;
    expect(ent).toEqual({ media: { autoPrimary: false, tintFromCover: false, lyricsOffsets: { abc: 500 } }, movie: { summaryOnPause: true } });
    expect(Object.keys(DEFAULTS.modules)).not.toEqual(expect.arrayContaining(["audio"]));
    rmSync(dir, { recursive: true, force: true });
  });
  it("importConfig: bỏ qua êm khóa không còn, vẫn nhận phần còn lại", async () => {
    const { DEFAULTS } = await import("../../src/main/settings");
    const { FRAGMENTS } = await import("../../src/main/settings-fragments");
    const { EXPORT_VERSION, importConfig } = await import("../../src/core/settings-export");
    const env = { defaults: DEFAULTS as never, fragments: FRAGMENTS as never };
    const r = importConfig(JSON.stringify({ version: EXPORT_VERSION, exportedAt: "2026-01-01T00:00:00.000Z", data: OLD }), structuredClone(DEFAULTS) as never, env);
    expect(r.patch).toMatchObject({ language: "en", modules: { controls: true, pomodoro: false } });
    expect((r.patch.features as Record<string, unknown>).ent).toBeDefined();
    for (const id of ["audio", "game", "chips", "study", "liveactivity"]) {
      expect(r.patch.modules).not.toHaveProperty(id);
      expect(r.skipped).toContainEqual({ key: `modules.${id}`, reason: "unknown" });
    }
  });
});
