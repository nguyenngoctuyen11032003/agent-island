import { app, dialog } from "electron";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportConfig, importConfig, MAX_IMPORT_BYTES, resetAll, resetSection, SECTION_IDS, sections, type ConfigEnv, type FragmentLike } from "../../core/settings-export";
import type { FeatureContext } from "../ipc-registry";
import { DEFAULTS } from "../settings";
import { FRAGMENTS } from "../settings-fragments";

/**
 * Feature "cfg" (M7, Prompt 16.3): xuất/nhập cấu hình, đặt lại theo mục, danh sách mục Cài đặt.
 * Kênh (CFG_CHANNELS): export · import · resetSection(id) · resetAll(true) · sections.
 *
 * KHÔNG nhận đường dẫn từ renderer: tệp xuất/nhập luôn chọn bằng hộp thoại hệ thống mở từ main (hoặc dán văn bản JSON, giới hạn kích thước).
 * Feature KHÔNG tự ghi cài đặt: `import`, `resetSection`, `resetAll` trả `{ patch }` để renderer gửi qua `settings:set`
 * (đã có sanitize + mergeFeatures validate). Lõi: src/core/settings-export.ts.
 */
const ENV: ConfigEnv = { defaults: DEFAULTS as unknown as Record<string, unknown>, fragments: FRAGMENTS as unknown as readonly FragmentLike[] };

const sectionId = (v: unknown): v is string => typeof v === "string" && (SECTION_IDS as readonly string[]).includes(v);

export function register(f: FeatureContext): void {
  const cur = () => f.settings() as unknown as Record<string, unknown>;

  f.handle("cfg:sections", () => sections());

  f.handle("cfg:export", async () => {
    const day = new Date().toISOString().slice(0, 10);
    let dir: string;
    try { dir = app.getPath("downloads"); } catch { return { ok: false as const, error: "no-downloads" }; }
    const pick = await dialog.showSaveDialog({
      title: "Agent Island",
      defaultPath: join(dir, `agent-island-${cur().language === "en" ? "config" : "cau-hinh"}-${day}.json`),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (pick.canceled || !pick.filePath) return { ok: false as const, canceled: true };
    const doc = exportConfig(cur(), ENV);
    try { writeFileSync(pick.filePath, JSON.stringify(doc, null, 2) + "\n", "utf8"); } catch (e) { return { ok: false as const, error: (e as Error).message.slice(0, 120) }; }
    return { ok: true as const, path: pick.filePath, count: Object.keys(doc.data).length };
  });

  /** Không có đối số: mở hộp thoại chọn tệp (main chọn). Có `{ text }`: nhập từ văn bản JSON đã dán. Không áp dụng: chỉ trả bản vá. */
  f.handle("cfg:import", async (_e, arg: unknown) => {
    const a = arg && typeof arg === "object" ? (arg as Record<string, unknown>) : {};
    let text: string;
    if (typeof a.text === "string") {
      text = a.text;
    } else {
      const pick = await dialog.showOpenDialog({ title: "Agent Island", properties: ["openFile"], filters: [{ name: "JSON", extensions: ["json"] }] });
      const file = pick.filePaths?.[0];
      if (pick.canceled || !file) return { ok: false as const, canceled: true };
      try {
        if (statSync(file).size > MAX_IMPORT_BYTES) return { ok: false as const, error: "too-large" };
        text = readFileSync(file, "utf8");
      } catch (e) { return { ok: false as const, error: (e as Error).message.slice(0, 120) }; }
    }
    const r = importConfig(text, cur(), ENV);
    return { ok: r.accepted.length > 0, patch: r.patch, accepted: r.accepted, skipped: r.skipped };
  });

  f.handle("cfg:resetSection", (_e, id: unknown) => (sectionId(id) ? { ok: true as const, ...resetSection(id, cur(), ENV) } : { ok: false as const, patch: {}, changed: [] as string[] }));
  /** Phải truyền `true` (đã xác nhận ở giao diện) để tránh gọi nhầm. */
  f.handle("cfg:resetAll", (_e, confirm: unknown) => (confirm === true ? { ok: true as const, ...resetAll(cur(), ENV) } : { ok: false as const, patch: {}, changed: [] as string[] }));
}
