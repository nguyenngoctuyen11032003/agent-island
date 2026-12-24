/**
 * Sổ "đang bận âm thanh" của cửa sổ: mic đang thu một lượt, máy đang đọc to, đang đọc chính tả.
 * Âm báo (renderer/sound.ts) chờ tới khi sổ trống. Tách riêng để mic/giọng đọc không phải kéo theo phần phát âm.
 */
let holders = 0;
const listeners = new Set<(busy: boolean) => void>();
const tell = () => { for (const f of listeners) f(holders > 0); };

/** Lượt nghe đang chờ (Live) mà chưa ai nói: chưa tính là bận, âm báo tới thì lấy lại mic. */
const soft = new Set<() => void>();

/**
 * Đánh dấu bận; trả hàm nhả (gọi nhiều lần cũng chỉ tính một). `yieldMic`: giữ MỀM. Khi có âm cần phát, hàm này được gọi:
 * trả true = đã bỏ lượt nghe; false = người dùng đang nói, từ đó tính là bận thật.
 */
export function holdAudio(yieldMic?: () => boolean): () => void {
  let done = false, hard = false;
  const promote = () => { hard = true; if (holders++ === 0) tell(); };
  const ask = () => { if (yieldMic!()) release(); else { soft.delete(ask); promote(); } };
  const release = () => { if (done) return; done = true; soft.delete(ask); if (hard && --holders === 0) tell(); };
  if (yieldMic) soft.add(ask); else promote();
  return release;
}

/** Sắp phát âm báo: lấy lại mic từ các lượt nghe rỗng. Trả true nếu giờ không còn ai bận. */
export function yieldSoftHolds(): boolean {
  for (const ask of [...soft]) ask();
  return holders === 0;
}

/** Mốc (performance.now) âm báo đang/vừa phát sẽ tắt: lượt nghe mới chờ qua mốc này để không thu lại chính nó. */
let cueEnd = 0;
export const markCue = (endsAt: number): void => { cueEnd = endsAt; };
export const cueEndsAt = (): number => cueEnd;

export function subscribeAudioBusy(f: (busy: boolean) => void): () => void {
  listeners.add(f);
  f(holders > 0);
  return () => { listeners.delete(f); };
}
