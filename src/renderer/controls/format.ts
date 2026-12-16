import type { UnavailableReason } from "../../main/modules/controls-win/types";
import type { Key } from "../i18n";

/** Cường độ Wi-Fi (0–100 của wlanapi) → số vạch 0–4. */
export function signalBars(signal: number): number {
  if (signal >= 75) return 4;
  if (signal >= 50) return 3;
  if (signal >= 25) return 2;
  return signal > 0 ? 1 : 0;
}

export const batteryLow = (pct: number | null): boolean => pct !== null && pct <= 20;

export function reasonKey(r: UnavailableReason | undefined): Key {
  return `controls.reason-${r ?? "error"}` as Key;
}
