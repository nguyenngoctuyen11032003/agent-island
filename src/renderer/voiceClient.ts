import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceState = "idle" | "listening" | "transcribing";

function wav16(chunks: Float32Array[], rate: number): ArrayBuffer {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, c[i]!)) * 0x7fff, true);
  return buf;
}

const MIN_RMS = 0.012;
const SILENCE_MS = 1400;
const MAX_MS = 30_000;
const NO_SPEECH_MS = 8000;

/**
 * Thu giọng nói khi bạn bấm nút: mở mic → 16 kHz mono → tự dừng khi im lặng → nhận dạng trên máy.
 * Mic chỉ mở trong lúc "đang nghe"; xong là đóng ngay.
 */
export function useVoice(onText: (text: string) => void, onProblem: (msg: string) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const [level, setLevel] = useState(0);
  const stopRef = useRef<((cancel?: boolean) => void) | null>(null);

  const stop = useCallback(() => stopRef.current?.(), []);
  /** Hủy thu âm, không nhận dạng. */
  const cancel = useCallback(() => stopRef.current?.(true), []);
  useEffect(() => () => stopRef.current?.(true), []);

  const start = useCallback(async (problemTexts: { micDenied: string; noSpeech: string }) => {
    if (stopRef.current) return;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
    catch { onProblem(problemTexts.micDenied); return; }
    const ctx = new AudioContext({ sampleRate: 16000 });
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    const t0 = Date.now();
    let lastVoice = t0, heard = false, finished = false, floor = 0, floorN = 0;
    setState("listening");

    const finish = async (cancel = false) => {
      if (finished) return;
      finished = true; stopRef.current = null;
      proc.disconnect(); src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      const rate = ctx.sampleRate;
      void ctx.close();
      setLevel(0);
      if (cancel) { setState("idle"); return; }
      if (!heard) { setState("idle"); onProblem(problemTexts.noSpeech); return; }
      setState("transcribing");
      const r = await window.island.invoke<{ ok: boolean; text?: string; message?: string }>("voice:transcribe", wav16(chunks, rate));
      setState("idle");
      if (!r.ok) onProblem(r.message ?? "Voice error");
      else if (r.text) onText(r.text);
      else onProblem(problemTexts.noSpeech);
    };
    stopRef.current = (cancel) => void finish(cancel);

    proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(d));
      let sum = 0;
      for (let i = 0; i < d.length; i++) sum += d[i]! * d[i]!;
      const rms = Math.sqrt(sum / d.length);
      setLevel(Math.min(1, rms * 8));
      const now = Date.now();
      // 400 ms đầu đo nền ồn; ngưỡng nói = 3 lần nền (tối thiểu MIN_RMS) để mic nhỏ hay phòng ồn đều chạy đúng.
      if (now - t0 < 400) { floor = (floor * floorN + rms) / (floorN + 1); floorN++; }
      else if (rms > Math.max(MIN_RMS, floor * 3)) { heard = true; lastVoice = now; }
      if ((heard && now - lastVoice > SILENCE_MS) || now - t0 > MAX_MS || (!heard && now - t0 > NO_SPEECH_MS)) void finish();
    };
    src.connect(proc);
    proc.connect(ctx.destination); // cần để ScriptProcessor chạy; không ghi gì ra loa
  }, [onText, onProblem]);

  return { state, level, start, stop, cancel };
}

/** Đọc to nếu hệ điều hành có giọng đúng ngôn ngữ. Trả false khi không có. */
export function speak(text: string, lang: "vi" | "en"): boolean {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const v = voices.find((x) => x.lang.toLowerCase().startsWith(lang));
  if (!v) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
  return true;
}
