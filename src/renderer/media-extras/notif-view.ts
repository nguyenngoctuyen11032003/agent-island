/** Logic thuần cho tab Thông báo (test ở tests/peeks-media/notif-view.test.ts). */

/** "vừa xong" (< 1 phút), rồi số phút (< 60), số giờ (< 24) hoặc số ngày trước: không dồn mọi tin cũ về "99 phút". */
export function relTime(at: number, now: number): { n?: number; unit?: "min" | "hour" | "day" } {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  if (m < 1) return {};
  if (m < 60) return { n: m, unit: "min" };
  if (m < 24 * 60) return { n: Math.floor(m / 60), unit: "hour" };
  return { n: Math.floor(m / (24 * 60)), unit: "day" };
}

/** Dòng trạng thái đầu tab theo công tắc chép thông báo Windows và quyền Windows. */
export function accessNote(mirror: boolean, access: string): { key: "mirrorOff" | "denied" | "starting" | "error" | "unsupported"; tone: "info" | "warn" } | null {
  if (access === "unsupported") return { key: "unsupported", tone: "info" };
  if (!mirror) return { key: "mirrorOff", tone: "info" };
  if (access === "Denied") return { key: "denied", tone: "warn" };
  if (access === "starting") return { key: "starting", tone: "info" };
  if (access === "error") return { key: "error", tone: "warn" };
  return null;
}
