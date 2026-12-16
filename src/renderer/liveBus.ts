/** Yêu cầu "mở chế độ nói trực tiếp" (phím tắt / menu khay) gửi tới tab Trợ lý, kể cả khi tab chưa được dựng. */
let pending = false;
const subs = new Set<() => void>();
export function requestLive() { if (subs.size) subs.forEach((f) => f()); else pending = true; }
export function onLiveRequest(f: () => void) { subs.add(f); if (pending) { pending = false; queueMicrotask(f); } return () => { subs.delete(f); }; }

/** Ghim island (để nó không tự thu khi chuột rời đi) trong lúc đang nói trực tiếp. App đăng ký hàm này. */
let pinner: (() => void) | null = null;
export function setPinner(f: (() => void) | null) { pinner = f; }
export function pinIsland() { pinner?.(); }
