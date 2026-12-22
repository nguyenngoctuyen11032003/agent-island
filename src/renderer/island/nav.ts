/** Vuốt "tab kế/trước". Trang chủ không nằm trên dock: tiến thì vào tab đầu, lùi thì vào tab cuối. */
export function nextTab(ids: readonly string[], current: string, dir: 1 | -1): string | undefined {
  const i = ids.indexOf(current);
  if (i < 0) return ids[dir === 1 ? 0 : ids.length - 1];
  return ids[(i + dir + ids.length) % ids.length];
}

/** Có lý do giữ island MỚI xuất hiện so với lần trước không (hold cũ còn đó hoặc mất đi thì không tính). */
export const hasNewHold = (prev: readonly string[], next: readonly string[]): boolean => next.some((r) => !prev.includes(r));
