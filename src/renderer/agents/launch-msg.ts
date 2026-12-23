// Dịch mã kết quả khởi chạy (agent:launch) sang chuỗi giao diện; mã lạ thì dùng message gốc từ main.
import type { Te } from "./i18n";
import { shortPath } from "./launch-model";

export interface LaunchRes { ok: boolean; message: string; reason?: string; detail?: string }
const KEYS = ["badAgent", "badTask", "winOnly", "notFound", "unknownProject", "unknownFolder", "badSession", "badModel", "failed", "opened"] as const;

export function launchText(r: LaunchRes | null | undefined, te: Te): string {
  if (!r) return te("launch_failed");
  if (r.reason && (KEYS as readonly string[]).includes(r.reason)) return te(`launch_${r.reason}` as never, { detail: r.reason === "opened" ? shortPath(r.detail ?? "") : (r.detail ?? "") });
  return r.message || te("launch_failed");
}
