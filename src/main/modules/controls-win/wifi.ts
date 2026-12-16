import { asArray, clampPct, isRecord, radioOf, reasonOf, text } from "./reason";
import type { UnavailableReason, WifiNetwork, WifiState } from "./types";

const MAX_NETWORKS = 30;

export const wifiUnavailable = (reason: UnavailableReason): WifiState => ({ status: "unavailable", reason, radio: "unknown", networks: [], current: null });

/** Chuẩn hoá kết quả op "wifi" của worker (wlanapi + WinRT Radio). */
export function parseWifi(raw: unknown): WifiState {
  if (!isRecord(raw)) return wifiUnavailable("error");
  if (asArray(raw.interfaces).length === 0) return wifiUnavailable("no-adapter");
  const radio = radioOf(raw.radio);
  // Radio tắt: Windows có thể vẫn trả danh sách cũ trong bộ đệm, không hiển thị.
  const on = radio === "on" || radio === "unknown";
  const bySsid = new Map<string, WifiNetwork>();
  for (const n of on ? asArray(raw.networks) : []) {
    if (!isRecord(n)) continue;
    const ssid = text(n.ssid, 64);
    if (!ssid.trim()) continue; // mạng ẩn
    const cur: WifiNetwork = { ssid, signal: clampPct(n.signal), secured: n.secured === true, saved: n.saved === true, connected: n.connected === true, profile: n.saved === true ? text(n.profile, 256) : "" };
    const prev = bySsid.get(ssid);
    if (!prev) { bySsid.set(ssid, cur); continue; }
    bySsid.set(ssid, {
      ssid, signal: Math.max(prev.signal, cur.signal), secured: prev.secured || cur.secured,
      saved: prev.saved || cur.saved, connected: prev.connected || cur.connected, profile: prev.profile || cur.profile,
    });
  }
  const rank = (n: WifiNetwork) => (n.connected ? 2 : n.saved ? 1 : 0);
  const networks = [...bySsid.values()].sort((a, b) => rank(b) - rank(a) || b.signal - a.signal || a.ssid.localeCompare(b.ssid)).slice(0, MAX_NETWORKS);
  const out: WifiState = { status: "ok", radio, networks, current: networks.find((n) => n.connected) ?? null };
  if (on && typeof raw.networksError === "string" && raw.networksError) out.listError = reasonOf(raw.networksError);
  return out;
}
