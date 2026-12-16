/** Âm báo ngắn bằng WebAudio (không cần file, không gọi mạng). */
let ctx: AudioContext | null = null;
export function chime(kind: "waiting" | "done" | "listen") {
  try {
    ctx ??= new AudioContext();
    // "listen": một tiếng ngắn, nhẹ khi mic đã thật sự ghi (bấm phím tắt / nút mic) — nghe thấy là nói được.
    if (kind === "listen") {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
      o.type = "sine"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.08, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + 0.11);
      return;
    }
    const notes = kind === "done" ? [660, 880] : [520, 520];
    const t0 = ctx.currentTime;
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.13);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + i * 0.13 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.13 + 0.18);
      o.connect(g).connect(ctx!.destination);
      o.start(t0 + i * 0.13);
      o.stop(t0 + i * 0.13 + 0.2);
    });
  } catch { /* không có audio */ }
}
