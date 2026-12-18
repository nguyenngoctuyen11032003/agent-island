import type { UnavailableReason } from "./types";

/** PowerShell ConvertTo-Json gộp mảng một phần tử thành object và mảng rỗng thành null: luôn đưa về mảng. */
export function asArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  return v === null || v === undefined ? [] : [v];
}

export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const clampPct = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 0);
export const text = (v: unknown, max = 256): string => (typeof v === "string" ? v.slice(0, max) : "");

/** Mã lỗi từ worker PowerShell (hoặc RpcError) → lý do hiển thị. */
export function reasonOf(code: unknown): UnavailableReason {
  const c = typeof code === "string" ? code : "";
  if (c === "timeout") return "timeout";
  if (c === "worker-failed") return "worker-failed";
  if (c.startsWith("access:") || c === "win32:5") return "access-denied";
  if (c === "no-interface") return "no-adapter";
  if (c === "no-radio") return "no-radio";
  if (c === "no-output") return "no-output";
  if (c === "mute-unsupported") return "unsupported";
  if (c === "no-mic") return "no-mic";
  if (c === "no-display") return "no-display";
  if (c === "capture-timeout") return "timeout";
  if (c === "capture-unsupported") return "unsupported";
  if (c.startsWith("hotspot:")) return hotspotReason(c) ?? "error";
  return "error";
}

export function radioOf(v: unknown): "on" | "off" | "disabled" | "unknown" {
  return v === "On" ? "on" : v === "Off" ? "off" : v === "Disabled" ? "disabled" : "unknown";
}

/** Mã lỗi `hotspot:<Status>` của worker → lý do. */
function hotspotReason(code: string): UnavailableReason | null {
  if (!code.startsWith("hotspot:")) return null;
  const s = code.slice(8);
  if (s === "NoInternet" || s === "NetworkLimitedConnectivity") return "no-internet";
  if (s === "OperationInProgress") return "busy";
  if (s === "WiFiDeviceOff" || s === "BluetoothDeviceOff" || s === "MobileBroadbandDeviceOff") return "no-radio";
  if (s === "DisabledByGroupPolicy") return "policy";
  if (s.startsWith("Disabled")) return "unsupported";
  return "error";
}
