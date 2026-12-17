/**
 * Trạng thái của MỘT lệnh gọi bất đồng bộ (11.6: trống · đang tải · lỗi, kèm thành công). Phần thuần, không React.
 * idle = chưa gọi (trống) · loading · ok · error. Hook `useCall` ở useCall.ts dùng bộ giảm này.
 */
export type CallState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ok"; value: T }
  | { status: "error"; message: string };

export type CallAction<T> = { type: "start" } | { type: "ok"; value: T } | { type: "fail"; message: string } | { type: "reset" };

export const IDLE: CallState<never> = { status: "idle" };

export function callReducer<T>(s: CallState<T>, a: CallAction<T>): CallState<T> {
  switch (a.type) {
    case "start": return s.status === "loading" ? s : { status: "loading" };
    case "ok": return { status: "ok", value: a.value };
    case "fail": return { status: "error", message: a.message };
    case "reset": return { status: "idle" };
  }
}

/** Lỗi bất kỳ → một dòng đọc được (không bao giờ hiện "[object Object]" hay stack). */
export function errorText(e: unknown, fallback: string): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const one = raw.replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, "").split("\n")[0]?.trim() ?? "";
  return one.length > 0 ? one.slice(0, 240) : fallback;
}
