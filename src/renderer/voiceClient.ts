import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceState = "idle" | "listening" | "transcribing";
export interface MicPrefs { mic: string; noise: boolean }
export interface TranscribeReply { ok: boolean; text?: string; message?: string; ms?: number; model?: string; gpu?: boolean; speechMs?: number }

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

/** Danh sách mic (cần quyền mic của cửa sổ; tên rỗng khi chưa có quyền). */
export async function listMics(): Promise<Array<{ id: string; label: string }>> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications" && d.label).map((d) => ({ id: d.deviceId, label: d.label }));
}

/**
 * Ràng buộc mic cho nhận dạng giọng nói:
 * - KHÔNG lọc ồn của trình duyệt (mặc định): lọc ồn bóp mất phụ âm cao → whisper nghe sai dấu/âm. Whisper vốn chịu ồn tốt.
 * - Giữ khử vọng (để không thu lại tiếng trợ lý đang đọc) và tự cân âm lượng (mic laptop thường nhỏ).
 * - Mic đã chọn tìm theo TÊN (mã thiết bị có thể đổi giữa các lần chạy); không thấy thì dùng mic mặc định.
 */
export async function micConstraints(p: MicPrefs): Promise<MediaTrackConstraints> {
  const c: MediaTrackConstraints = { channelCount: 1, echoCancellation: true, noiseSuppression: p.noise, autoGainControl: true };
  if (p.mic) {
    try { const m = (await listMics()).find((d) => d.label === p.mic); if (m) c.deviceId = { exact: m.id }; } catch { /* dùng mặc định */ }
  }
  return c;
}

const MIN_RMS = 0.01;
const SILENCE_MS = 1500;
const MAX_MS = 30_000;
const NO_SPEECH_MS = 8000;

export interface Recording { wav: ArrayBuffer; heard: boolean; ms: number }
export interface RecordHandle { done: Promise<Recording | null>; stop(): void; cancel(): void }

/**
 * Mở mic → 16 kHz mono → tự dừng khi bạn ngừng nói. Mic chỉ mở trong lúc ghi; xong là đóng ngay.
 * Ném lỗi "denied" nếu không mở được mic. `done` trả null khi bị hủy.
 */
export async function record(p: MicPrefs, onLevel: (l: number) => void, opts: { maxMs?: number } = {}): Promise<RecordHandle> {
  const maxMs = opts.maxMs ?? MAX_MS;
  // Nạp mô hình nhận dạng sẵn trong lúc bạn nói (không chờ; lỗi thì lúc nhận dạng tự xử lý).
  void window.island.invoke("voice:warm").catch(() => {});
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: await micConstraints(p) }); }
  catch { throw new Error("denied"); }
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const t0 = Date.now();
  let lastVoice = t0, heard = false, finished = false, floor = 0, floorN = 0;
  let resolve!: (r: Recording | null) => void;
  const done = new Promise<Recording | null>((r) => (resolve = r));

  const finish = (cancel = false) => {
    if (finished) return;
    finished = true;
    proc.onaudioprocess = null;
    proc.disconnect(); src.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    const rate = ctx.sampleRate;
    void ctx.close();
    onLevel(0);
    resolve(cancel ? null : { wav: wav16(chunks, rate), heard, ms: Date.now() - t0 });
  };

  proc.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(d));
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i]! * d[i]!;
    const rms = Math.sqrt(sum / d.length);
    onLevel(Math.min(1, rms * 8));
    const now = Date.now();
    // 400 ms đầu đo nền ồn; sau đó nền vẫn được cập nhật chậm khi không nói (phòng ồn dần lên/xuống).
    const thr = Math.max(MIN_RMS, floor * 3);
    if (now - t0 < 400) { floor = (floor * floorN + rms) / (floorN + 1); floorN++; }
    else if (rms > thr) { heard = true; lastVoice = now; }
    else floor = floor * 0.95 + rms * 0.05;
    if ((heard && now - lastVoice > SILENCE_MS) || now - t0 > maxMs || (!heard && now - t0 > NO_SPEECH_MS)) finish();
  };
  src.connect(proc);
  proc.connect(ctx.destination); // cần để ScriptProcessor chạy; không ghi gì ra loa
  return { done, stop: () => finish(), cancel: () => finish(true) };
}

/**
 * Thu giọng nói khi bạn bấm nút rồi nhận dạng trên máy.
 */
export function useVoice(onText: (text: string) => void, onProblem: (msg: string) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const [level, setLevel] = useState(0);
  const handle = useRef<RecordHandle | null>(null);
  const busy = useRef(false);

  const stop = useCallback(() => handle.current?.stop(), []);
  /** Hủy thu âm, không nhận dạng. */
  const cancel = useCallback(() => handle.current?.cancel(), []);
  useEffect(() => () => handle.current?.cancel(), []);

  const start = useCallback(async (problemTexts: { micDenied: string; noSpeech: string }) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const prefs = await window.island.invoke<MicPrefs>("voice:prefs").catch(() => ({ mic: "", noise: false }));
      let h: RecordHandle;
      try { h = await record(prefs, setLevel); }
      catch { onProblem(problemTexts.micDenied); return; }
      handle.current = h;
      setState("listening");
      const rec = await h.done;
      handle.current = null;
      if (!rec) { setState("idle"); return; }
      if (!rec.heard) { setState("idle"); onProblem(problemTexts.noSpeech); return; }
      setState("transcribing");
      const r = await window.island.invoke<TranscribeReply>("voice:transcribe", rec.wav);
      setState("idle");
      if (!r.ok) onProblem(r.message ?? "Voice error");
      else if (r.text) onText(r.text);
      else onProblem(problemTexts.noSpeech);
    } finally { busy.current = false; }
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
