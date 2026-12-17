/**
 * Điều hướng bằng bàn phím cho nhóm phần tử xếp thành danh sách (Segmented, Menu). THUẦN, không DOM, test được.
 */
export type NavKey = "next" | "prev" | "first" | "last";

/** Chỉ số mới sau khi bấm phím; bỏ qua mục vô hiệu; quay vòng. Trả -1 nếu không còn mục nào dùng được. */
export function moveIndex(disabled: readonly boolean[], current: number, key: NavKey, wrap = true): number {
  const n = disabled.length;
  const ok = (i: number) => i >= 0 && i < n && !disabled[i];
  if (key === "first") { for (let i = 0; i < n; i++) if (ok(i)) return i; return -1; }
  if (key === "last") { for (let i = n - 1; i >= 0; i--) if (ok(i)) return i; return -1; }
  const step = key === "next" ? 1 : -1;
  if (n === 0) return -1;
  // current < 0 (chưa có mục nào được chọn): "next" bắt đầu từ đầu, "prev" từ cuối.
  let i = current < 0 || current >= n ? (step === 1 ? -1 : n) : current;
  for (let k = 0; k < n; k++) {
    i += step;
    if (i >= n || i < 0) { if (!wrap) return ok(current) ? current : -1; i = (i + n) % n; }
    if (ok(i)) return i;
  }
  return ok(current) ? current : -1;
}

/** Ánh xạ `KeyboardEvent.key` sang hướng di chuyển (mũi tên + Home/End). */
export function keyToNav(key: string, orientation: "horizontal" | "vertical" | "both" = "both"): NavKey | null {
  const h = orientation !== "vertical", v = orientation !== "horizontal";
  if ((key === "ArrowRight" && h) || (key === "ArrowDown" && v)) return "next";
  if ((key === "ArrowLeft" && h) || (key === "ArrowUp" && v)) return "prev";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}

/** Tìm theo ký tự gõ nhanh (typeahead) trong menu: mục KẾ TIẾP có nhãn bắt đầu bằng `query`, quay vòng từ `current`. */
export function typeahead(labels: readonly string[], disabled: readonly boolean[], current: number, query: string): number {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return -1;
  const n = labels.length;
  // Gõ lặp một ký tự (aaa) thì xoay vòng qua các mục cùng chữ cái đầu.
  const start = q.length === 1 || [...q].every((c) => c === q[0]) ? current + 1 : Math.max(current, 0);
  const needle = q.length > 1 && [...q].every((c) => c === q[0]) ? q[0]! : q;
  for (let k = 0; k < n; k++) {
    const i = (start + k + n) % n;
    if (!disabled[i] && labels[i]!.toLocaleLowerCase().startsWith(needle)) return i;
  }
  return -1;
}
