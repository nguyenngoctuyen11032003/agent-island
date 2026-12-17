import type { DisplayInfo } from "../../core/m7-types";
import { PLACE_ALIGNS, normalizePrefs, type PlaceResult, type PlacementPrefs } from "../../core/placement";
import {
  configFromSettings, listDisplays, parseChoice, previewPlacement,
  type PlaceConfig, type PlacementController, type ScreenLike,
} from "./controller";

/**
 * Nghiệp vụ của kênh `place:*` (tách khỏi electron để test): kiểm tham số CHẶT (sai kiểu/khóa lạ → từ chối), kẹp giá trị ngoài miền.
 * Không bao giờ nhận đường dẫn/chuỗi tự do từ renderer. Lưu cài đặt do renderer làm (setFeature("ui", { placement }) + display); apply chỉ áp trực tiếp.
 */

export interface PlaceServiceDeps {
  screen(): ScreenLike;
  controller(): PlacementController | null;
  settings(): { display?: unknown; features?: unknown };
}

export type ParseOutcome = { ok: true; cfg: PlaceConfig } | { ok: false; error: "bad-args" | "bad-display" };
export type PlaceReply =
  | { ok: true; placement: PlacementPrefs; display: PlaceConfig["choice"]; result: PlaceResult | null; applied?: boolean }
  | { ok: false; error: "bad-args" | "bad-display" };

const KEYS = new Set(["align", "offsetX", "offsetY", "avoidNotch", "pushWindows"]);
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** `rawPlacement` thiếu trường → giữ giá trị đang lưu. Sai kiểu → từ chối (không đoán). Ngoài miền → kẹp. */
export function parsePlaceArgs(rawPlacement: unknown, rawDisplay: unknown, current: PlaceConfig): ParseOutcome {
  if (!isPlain(rawPlacement)) return { ok: false, error: "bad-args" };
  for (const k of Object.keys(rawPlacement)) if (!KEYS.has(k)) return { ok: false, error: "bad-args" };
  const r = rawPlacement;
  if (r.align !== undefined && !(typeof r.align === "string" && (PLACE_ALIGNS as readonly string[]).includes(r.align))) return { ok: false, error: "bad-args" };
  if (r.offsetX !== undefined && !finite(r.offsetX)) return { ok: false, error: "bad-args" };
  if (r.offsetY !== undefined && !finite(r.offsetY)) return { ok: false, error: "bad-args" };
  if (r.avoidNotch !== undefined && typeof r.avoidNotch !== "boolean") return { ok: false, error: "bad-args" };
  if (r.pushWindows !== undefined && typeof r.pushWindows !== "boolean") return { ok: false, error: "bad-args" };
  const choice = rawDisplay === undefined || rawDisplay === null ? current.choice : parseChoice(rawDisplay);
  if (choice === null) return { ok: false, error: "bad-display" };
  const prefs = normalizePrefs({ ...current.prefs, ...r });
  return { ok: true, cfg: { choice, prefs, hotZone: current.hotZone } };
}

export function createPlaceService(deps: PlaceServiceDeps) {
  const current = () => configFromSettings(deps.settings());
  return {
    displays: (): DisplayInfo[] => listDisplays(deps.screen()),
    preview(rawPlacement: unknown, rawDisplay?: unknown): PlaceReply {
      const p = parsePlaceArgs(rawPlacement, rawDisplay, current());
      if (!p.ok) return p;
      const c = deps.controller();
      return { ok: true, placement: p.cfg.prefs, display: p.cfg.choice, result: c ? c.preview(p.cfg) : previewPlacement(deps.screen(), p.cfg) };
    },
    apply(rawPlacement: unknown, rawDisplay?: unknown): PlaceReply {
      const p = parsePlaceArgs(rawPlacement, rawDisplay, current());
      if (!p.ok) return p;
      const c = deps.controller();
      if (!c) return { ok: true, placement: p.cfg.prefs, display: p.cfg.choice, result: previewPlacement(deps.screen(), p.cfg), applied: false };
      const result = c.applyOverride(p.cfg);
      return { ok: true, placement: p.cfg.prefs, display: p.cfg.choice, result, applied: result !== null };
    },
  };
}
