/**
 * Sổ "đang bận âm thanh" của cửa sổ: mic đang thu một lượt, máy đang đọc to, đang đọc chính tả.
 * Âm báo (renderer/sound.ts) chờ tới khi sổ trống. Tách riêng để mic/giọng đọc không phải kéo theo phần phát âm.
 */
let holders = 0;
const listeners = new Set<(busy: boolean) => void>();
const tell = () => { for (const f of listeners) f(holders > 0); };

/** Đánh dấu bận; trả hàm nhả (gọi nhiều lần cũng chỉ tính một). */
export function holdAudio(): () => void {
  if (holders++ === 0) tell();
  let done = false;
  return () => { if (done) return; done = true; if (--holders === 0) tell(); };
}

export function subscribeAudioBusy(f: (busy: boolean) => void): () => void {
  listeners.add(f);
  f(holders > 0);
  return () => { listeners.delete(f); };
}
