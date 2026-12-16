/** Logic thuần cho tab Thông báo (test ở tests/peeks-media/notif-view.test.ts). */

/** "vừa xong" (< 1 phút) hoặc số phút trước; quá 99 phút thì giữ 99+. */
export function relTime(at: number, now: number): { n?: number } {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  return m < 1 ? {} : { n: Math.min(m, 99) };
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
