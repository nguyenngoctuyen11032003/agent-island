/**
 * Yêu cầu "mở chế độ nói trực tiếp" (phím tắt / menu khay / bóng trò chuyện) gửi tới tab Trợ lý, kể cả khi tab chưa được dựng.
 * `fresh`: bắt đầu bằng cuộc hội thoại MỚI trống (bóng trò chuyện: phiên cũ vẫn nằm trong danh sách, không kéo ngữ cảnh cũ).
 * `live: false`: chỉ mở phiên mới, không bật mic (chế độ ô nhập gọn khi không có giọng nói).
 */
export interface LiveRequest { fresh?: boolean; live?: boolean }
let pending: LiveRequest | null = null;
const subs = new Set<(r: LiveRequest) => void>();
export function requestLive(r: LiveRequest = {}) { if (subs.size) subs.forEach((f) => f(r)); else pending = r; }
export function onLiveRequest(f: (r: LiveRequest) => void) { subs.add(f); if (pending) { const p = pending; pending = null; queueMicrotask(() => f(p)); } return () => { subs.delete(f); }; }

/** Yêu cầu kết thúc Live (đường dừng chuẩn của AssistantView: setLive(false), nhả hold, lưu phiên) từ bóng trò chuyện khi người dùng bấm phím lần nữa. */
const endSubs = new Set<() => void>();
export function requestEndLive() { endSubs.forEach((f) => f()); }
export function onEndLiveRequest(f: () => void) { endSubs.add(f); return () => { endSubs.delete(f); }; }

/** Nút dừng cạnh quả cầu: ngừng câu trả lời đang nghĩ/đang nói (Live vẫn mở và nghe tiếp). */
const interruptSubs = new Set<() => void>();
export function requestInterrupt() { interruptSubs.forEach((f) => f()); }
export function onInterruptRequest(f: () => void) { interruptSubs.add(f); return () => { interruptSubs.delete(f); }; }

/** Chữ người dùng gõ ở ô nhập gọn của bóng trò chuyện → gửi như tin nhắn thường vào cuộc hội thoại hiện tại của AssistantView Trả false: chưa có AssistantView / không gửi được (bóng giữ lại chữ). */
const textSubs = new Set<(q: string) => boolean | Promise<boolean> | void>();
export async function sendOrbText(q: string): Promise<boolean> {
  if (!textSubs.size) return false;
  const r = await Promise.all([...textSubs].map((f) => f(q)));
  return r.every((x) => x !== false);
}
export function onOrbText(f: (q: string) => boolean | Promise<boolean> | void) { textSubs.add(f); return () => { textSubs.delete(f); }; }

/** Ghim island (để nó không tự thu khi chuột rời đi) trong lúc đang nói trực tiếp. App đăng ký hàm này. */
let pinner: (() => void) | null = null;
export function setPinner(f: (() => void) | null) { pinner = f; }
export function pinIsland() { pinner?.(); }

/** Khung trợ lý mở rộng (to) hay thường. Mặc định thường; nhớ lựa chọn giữa các lần mở. */
let wide = localStorage.getItem("ai-wide") === "1";
const wideSubs = new Set<(v: boolean) => void>();
export const isWide = () => wide;
export function setWide(v: boolean) { wide = v; localStorage.setItem("ai-wide", v ? "1" : "0"); wideSubs.forEach((f) => f(v)); }
export function onWide(f: (v: boolean) => void) { wideSubs.add(f); return () => { wideSubs.delete(f); }; }
