/** Debounce đơn giản (ô tìm kiếm): chỉ gọi giá trị cuối sau `ms`. */
export function createDebouncer<T>(fn: (v: T) => void, ms: number) {
  let id: ReturnType<typeof setTimeout> | undefined;
  return {
    call(v: T) { if (id !== undefined) clearTimeout(id); id = setTimeout(() => { id = undefined; fn(v); }, ms); },
    cancel() { if (id !== undefined) clearTimeout(id); id = undefined; },
  };
}
