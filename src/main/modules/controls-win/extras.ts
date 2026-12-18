import { asArray, clampPct, isRecord, text } from "./reason";
import type { AirplaneState, CaptureState, DisplayState, HotspotState, UnavailableReason } from "./types";

/**
 * Parser thuần cho các ô mới của Điều khiển nhanh (UX-B): Mobile Hotspot, Chế độ máy bay, độ sáng, chụp/quay.
 * Đầu vào là JSON worker PowerShell trả về (controls-win/script.ts), chưa tin cậy.
 */

export const hotspotUnavailable = (reason: UnavailableReason): HotspotState => ({ status: "unavailable", reason, on: false, changing: false, clients: 0, maxClients: 0 });
export const airplaneUnavailable = (reason: UnavailableReason): AirplaneState => ({ status: "unavailable", reason, on: false, radios: 0 });
export const displayUnavailable = (reason: UnavailableReason): DisplayState => ({ status: "unavailable", reason, brightness: null, levels: [] });
export const captureUnavailable = (reason: UnavailableReason): CaptureState => ({ status: "unavailable", reason, shot: false, record: false });

/** NetworkOperatorTetheringCapability (khác "Enabled") → lý do hiển thị. */
function capabilityReason(cap: string): UnavailableReason {
  if (cap === "DisabledByGroupPolicy") return "policy";
  return "unsupported"; // phần cứng/SKU/nhà mạng/ứng dụng bắt buộc chưa cài/không rõ: Windows không cho dùng hotspot
}

/** Chuẩn hoá op "hotspot". Không có kết nối Internet để chia sẻ → không khả dụng "no-internet". */
export function parseHotspot(raw: unknown): HotspotState {
  if (!isRecord(raw)) return hotspotUnavailable("error");
  if (raw.noProfile === true) return hotspotUnavailable("no-internet");
  const cap = text(raw.capability, 64);
  if (cap !== "Enabled") return hotspotUnavailable(capabilityReason(cap));
  const state = text(raw.state, 32);
  const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
  return { status: "ok", on: state === "On", changing: state === "InTransition", clients: num(raw.clients, 999), maxClients: num(raw.max, 999) };
}

/** Chuẩn hoá op "airplane": máy bay bật khi KHÔNG còn bộ phát nào đang bật. Chỉ có bộ phát "Disabled" (công tắc phần cứng) thì coi như không dùng được. */
export function parseAirplane(raw: unknown): AirplaneState {
  if (!isRecord(raw)) return airplaneUnavailable("error");
  const radios = asArray(raw.radios).filter(isRecord).map((r) => text(r.state, 16));
  if (radios.length === 0) return airplaneUnavailable("no-radio");
  if (radios.every((s) => s === "Disabled")) return airplaneUnavailable("no-radio");
  return { status: "ok", on: !radios.includes("On"), radios: radios.length };
}

/** Chuẩn hoá op "display". `supported:false` (máy để bàn, màn ngoài, không có WMI) → "no-display" (ô bị ẩn). */
export function parseDisplay(raw: unknown): DisplayState {
  if (!isRecord(raw)) return displayUnavailable("error");
  if (raw.supported !== true) return displayUnavailable("no-display");
  const levels = [...new Set(asArray(raw.levels).filter((v): v is number => typeof v === "number" && Number.isFinite(v)).map(clampPct))].sort((a, b) => a - b);
  // Màn hình đổi độ sáng từng 1% (101 mức): coi như liên tục, không mang cả mảng. Chỉ giữ khi máy chỉ có vài mức rời rạc.
  return { status: "ok", brightness: clampPct(raw.current), levels: levels.length > 0 && levels.length <= 20 ? levels : [] };
}

/** Chuẩn hoá op "capture-caps". */
export function parseCapture(raw: unknown): CaptureState {
  if (!isRecord(raw)) return captureUnavailable("error");
  const shot = raw.shot === true, record = raw.record === true;
  if (!shot && !record) return captureUnavailable("no-capture");
  return { status: "ok", shot, record };
}
