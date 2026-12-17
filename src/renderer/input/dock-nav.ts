/**
 * Mô hình thuần của điều hướng bàn phím trên dock (roving tabindex, mẫu "toolbar" của WAI-ARIA):
 * chỉ MỘT nút trên dock có tabindex=0 (nút "đang chọn bằng bàn phím"), các nút còn lại -1; Tab đi vào dock một lần,
 * mũi tên di chuyển trong dock. Không React, không DOM: hook `useDockNav` chỉ nối mô hình này với phần tử thật.
 */
export interface DockItem { id: string; disabled?: boolean }

export interface DockNavState {
  /** Nút đang giữ tabindex=0 (null nếu dock trống / mọi nút bị tắt). */
  active: string | null;
}

export interface DockNavOptions {
  /** Bố cục phải-sang-trái: mũi tên trái/phải đảo nghĩa. */
  rtl?: boolean;
  /** Đi quá đầu/cuối thì quay vòng (mặc định có). */
  wrap?: boolean;
  /** Dock dọc: dùng mũi tên lên/xuống thay vì trái/phải. */
  vertical?: boolean;
}

export type DockNavKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End" | "Enter" | " " | "Escape";
const KEYS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " ", "Escape"]);
export const isDockNavKey = (k: string): k is DockNavKey => KEYS.has(k);

export interface DockNavResult {
  state: DockNavState;
  /** Phím đã được mô hình xử lý (hook gọi preventDefault). Phím có Ctrl/Alt/Meta không bao giờ được xử lý. */
  handled: boolean;
  /** Cần chuyển focus DOM sang nút này. */
  focus?: string;
  /** Enter/Space trên nút đang chọn. */
  activate?: string;
  /** Esc: người dùng muốn rời dock (thu island / trả focus). */
  escape?: boolean;
}

const enabled = (items: readonly DockItem[]) => items.filter((i) => !i.disabled);

/** Chọn nút khởi đầu: nút của màn hình hiện tại nếu dùng được, không thì nút đầu tiên dùng được. */
export function dockNavInit(items: readonly DockItem[], selectedId?: string): DockNavState {
  const ok = enabled(items);
  const sel = ok.find((i) => i.id === selectedId);
  return { active: sel?.id ?? ok[0]?.id ?? null };
}

/** Danh sách nút đổi (bật/tắt tab, đổi thứ tự): giữ nút đang chọn nếu còn dùng được, không thì quay về nút của màn hình hiện tại. */
export function dockNavSync(state: DockNavState, items: readonly DockItem[], selectedId?: string): DockNavState {
  if (state.active && enabled(items).some((i) => i.id === state.active)) return state;
  return dockNavInit(items, selectedId);
}

export const tabIndexOf = (state: DockNavState, id: string): 0 | -1 => (state.active === id ? 0 : -1);

export function dockNavKey(state: DockNavState, items: readonly DockItem[], key: string, mods: { ctrl?: boolean; alt?: boolean; meta?: boolean } = {}, opts: DockNavOptions = {}): DockNavResult {
  const none: DockNavResult = { state, handled: false };
  if (!isDockNavKey(key) || mods.ctrl || mods.alt || mods.meta) return none;
  const ok = enabled(items);
  if (ok.length === 0) return key === "Escape" ? { state, handled: true, escape: true } : none;
  const wrap = opts.wrap ?? true;
  const idx = Math.max(0, ok.findIndex((i) => i.id === state.active));
  const move = (to: number): DockNavResult => {
    const id = ok[to]!.id;
    return { state: { active: id }, handled: true, focus: id };
  };
  const step = (d: 1 | -1): DockNavResult => {
    const n = idx + d;
    if (n < 0) return wrap ? move(ok.length - 1) : move(0);
    if (n >= ok.length) return wrap ? move(0) : move(ok.length - 1);
    return move(n);
  };
  const dir = opts.rtl ? -1 : 1;
  switch (key) {
    case "ArrowRight": return opts.vertical ? none : step((1 * dir) as 1 | -1);
    case "ArrowLeft": return opts.vertical ? none : step((-1 * dir) as 1 | -1);
    case "ArrowDown": return opts.vertical ? step(1) : none;
    case "ArrowUp": return opts.vertical ? step(-1) : none;
    case "Home": return move(0);
    case "End": return move(ok.length - 1);
    case "Enter":
    case " ": return { state, handled: true, activate: ok[idx]!.id };
    case "Escape": return { state, handled: true, escape: true };
  }
}
