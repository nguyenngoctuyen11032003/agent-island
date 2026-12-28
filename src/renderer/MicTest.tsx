import { useEffect, useRef, useState } from "react";
import { failureOfReason } from "../core/voice-engine";
import { runtimeText, sttErrorText, type RuntimeStatus } from "../core/voice-runtime";
import { failureText } from "./assistant/voice-problems";
import { useT } from "./i18n";
import "./settings-tabs/assistant-settings.css";
import { listMics, record, transcribeWithin, type RecordHandle, type TranscribeReply } from "./voiceClient";

/** Chọn mic (lưu theo TÊN thiết bị; "" = mặc định của Windows). */
export function MicSelect({ value, onChange, vi }: { value: string; onChange(v: string): void; vi: boolean }) {
  const [mics, setMics] = useState<Array<{ id: string; label: string }>>([]);
  useEffect(() => {
    const load = () => void listMics().then(setMics, () => setMics([]));
    load();
    const md = navigator.mediaDevices as MediaDevices | undefined;
    md?.addEventListener("devicechange", load);
    return () => md?.removeEventListener("devicechange", load);
  }, []);
  const missing = value && !mics.some((m) => m.label === value);
  return (
    <select className="asx-mic" value={value} onChange={(e) => onChange(e.target.value)} aria-label={vi ? "Micro" : "Microphone"}>
      <option value="">{vi ? "Mặc định của Windows" : "Windows default"}</option>
      {mics.map((m) => <option key={m.id} value={m.label}>{m.label}</option>)}
      {missing && <option value={value}>{value} ({vi ? "không thấy" : "not found"})</option>}
    </select>
  );
}

type Phase = "idle" | "rec" | "work";

/**
 * Thử mic ngay trong Cài đặt: nói một câu → xem chữ nhận được, mất bao lâu, chạy GPU hay CPU, và nghe lại
 * đúng những gì mic thu được (giữ trong bộ nhớ của cửa sổ này, không lưu ra đĩa).
 */
export function MicTest({ mic, noise, vi, ready, runtime }: { mic: string; noise: boolean; vi: boolean; ready: boolean; runtime?: RuntimeStatus }) {
  const broken = runtimeText(runtime, vi ? "vi" : "en");
  const [phase, setPhase] = useState<Phase>("idle");
  const [level, setLevel] = useState(0);
  const [res, setRes] = useState<(TranscribeReply & { heard: boolean }) | null>(null);
  const [url, setUrl] = useState("");
  const h = useRef<RecordHandle | null>(null);
  const t = useT();
  const tRef = useRef(t); tRef.current = t;
  // Engine hiện hành (cùng logic với nút mic): nếu là Windows thì thử bằng chính engine đó, chữ hiện dần khi nói.
  const [engine, setEngine] = useState<string>("");
  const [live, setLive] = useState("");
  const winOn = useRef(false);
  useEffect(() => { void window.island.invoke<{ engine: string }>("stt:plan").then((p) => setEngine(p.engine), () => setEngine("")); }, [ready]);
  useEffect(() => window.island.onVoice((ev: { type?: string; kind?: string; text?: string; reason?: string }) => {
    if (ev?.type !== "stt" || !winOn.current) return;
    if (ev.kind === "text") setLive(ev.text ?? "");
    else if (ev.kind === "error") { winOn.current = false; setPhase("idle"); setRes({ ok: false, heard: false, message: failureText(tRef.current, failureOfReason(ev.reason)) }); }
  }), []);
  useEffect(() => () => { if (winOn.current) { winOn.current = false; void window.island.invoke("stt:cancel").catch(() => undefined); } }, []);
  const winStart = async () => {
    setRes(null); setLive(""); winOn.current = true;
    const r = await window.island.invoke<{ ok: boolean; reason?: string }>("stt:start").catch(() => ({ ok: false, reason: "helper" }));
    if (!r.ok) { winOn.current = false; setRes({ ok: false, heard: false, message: failureText(tRef.current, failureOfReason(r.reason)) }); return; }
    setPhase("rec");
  };
  const winStop = async () => {
    const t0 = performance.now();
    setPhase("work");
    const r = await window.island.invoke<{ text?: string }>("stt:stop").catch(() => ({ text: "" }));
    winOn.current = false;
    setRes({ ok: true, heard: !!r.text, text: r.text ?? "", model: "Windows", gpu: false, ms: Math.round(performance.now() - t0) });
    setLive(""); setPhase("idle");
  };
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { h.current?.cancel(); audio.current?.pause(); }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const start = async () => {
    if (engine === "windows") { await winStart(); return; }
    setRes(null); audio.current?.pause();
    let handle: RecordHandle;
    try { handle = await record({ mic, noise }, setLevel, { maxMs: 15_000 }); }
    catch { setRes({ ok: false, heard: false, message: vi ? "Không mở được mic. Kiểm tra Windows › Quyền riêng tư › Micro." : "Couldn't open the mic. Check Windows › Privacy › Microphone." }); return; }
    h.current = handle; setPhase("rec");
    const rec = await handle.done;
    h.current = null; setLevel(0);
    if (!rec) { setPhase("idle"); return; }
    setUrl(URL.createObjectURL(new Blob([rec.wav], { type: "audio/wav" })));
    if (rec.stalled && !rec.heard) { setPhase("idle"); setRes({ ok: false, heard: false, message: vi ? "Mic không đưa âm thanh về. Chọn mic khác hoặc cắm lại rồi thử." : "The mic sent no audio. Pick another one or reconnect it, then try again." }); return; }
    if (!rec.heard) { setPhase("idle"); setRes({ ok: true, heard: false, text: "" }); return; }
    setPhase("work");
    // Kênh nhận dạng lỗi hay treo (tiến trình whisper chết…): nút không được kẹt ở "Đang nhận dạng…".
    const r = await transcribeWithin(window.island.invoke<TranscribeReply>("voice:transcribe", rec.wav));
    setRes({ ...r, ...(!r.ok && (r.code === "timeout" || r.code?.startsWith("runtime")) ? { message: sttErrorText(r.code, vi ? "vi" : "en") } : {}), heard: true });
    setPhase("idle");
  };
  const play = () => { if (!url) return; audio.current?.pause(); audio.current = new Audio(url); void audio.current.play(); };

  const hint = !res ? "" : !res.ok ? res.message ?? "" : !res.heard || !res.text
    ? (vi ? "Không nghe rõ tiếng nói. Bấm “Nghe lại”: nếu tiếng nhỏ/rè, chọn mic khác hoặc nói gần mic hơn." : "No clear speech heard. Press “Play back”: if it's quiet or muffled, pick another mic or speak closer.")
    : "";

  return (
    <div className="mictest">
      <div className="mt-row">
        {phase === "rec"
          ? <button type="button" className="pri" onClick={() => (winOn.current ? void winStop() : h.current?.stop())}>{vi ? "Dừng" : "Stop"}</button>
          : <button className="pri" disabled={(!ready && engine !== "windows") || phase === "work"} onClick={() => void start()}>{phase === "work" ? (vi ? "Đang nhận dạng…" : "Recognizing…") : (vi ? "Thử mic" : "Test mic")}</button>}
        <div className="mt-meter" role="meter" aria-label={vi ? "Mức âm" : "Level"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}><i style={{ transform: `scaleX(${level.toFixed(2)})` }} /></div>
        {url && phase === "idle" && <button onClick={play}>{vi ? "Nghe lại" : "Play back"}</button>}
      </div>
      {broken && engine !== "windows" && phase === "idle"
        ? <div className="err mt-note" role="alert">{broken.busy ?? broken.text} {!broken.busy && <button type="button" onClick={() => void window.island.invoke("voice:repair")}>{broken.button}</button>}</div>
        : !ready && engine !== "windows" && phase === "idle" && !res && <div className="muted mt-note">{vi ? "Cần tải nhận dạng giọng nói ở trên trước khi thử." : "Download speech recognition above before testing."}</div>}
      {phase === "rec" && <div className="muted mt-note" role="status">{vi ? "Nói một câu, ví dụ “Nhắc tôi ba giờ chiều mai họp nhóm”. Tự dừng khi bạn ngừng nói." : "Say a sentence. It stops when you stop talking."}</div>}
      {phase === "rec" && live && <div className="mt-out" role="status"><q>{live}</q></div>}
      {res?.ok && res.text && (
        <div className="mt-out" role="status">
          <q>{res.text}</q>
          <span className="muted">{res.model} · {res.model === "Windows" ? (vi ? "đám mây Microsoft" : "Microsoft cloud") : res.gpu ? "GPU" : "CPU"} · {((res.ms ?? 0) / 1000).toFixed(1).replace(".", vi ? "," : ".")} s</span>
        </div>
      )}
      {hint && <div className={res?.ok ? "muted mt-note" : "err mt-note"} role={res?.ok ? "status" : "alert"}>{hint}</div>}
    </div>
  );
}
