import { useCallback, useEffect, useRef, useState } from "react";
import { appendDictation, failureOfReason, type VoiceFailure } from "../../core/voice-engine";
import { holdAudio } from "../audio-busy";

interface SttEvent { type: "stt"; kind: "text" | "done" | "error" | "state"; text?: string; reason?: string }

/**
 * Đọc chính tả bằng nhận dạng có sẵn của Windows (main/audio/win-stt.ts): mic do main giữ, chữ tạm hiện dần vào ô nhập.
 * Không tự gửi; không đọc to. Người dùng gõ xen vào ô trong lúc đang nói thì ngừng ghi đè (chỉ nối chữ cuối khi dừng).
 */
export function useWinDictation(o: { getText(): string; setText(s: string): void; onProblem(f: VoiceFailure): void; onEnd(): void }) {
  const [active, setActive] = useState(false);
  const base = useRef("");
  const lastSet = useRef<string | null>(null);
  const on = useRef(false);
  const cb = useRef(o);
  cb.current = o;
  // Mic do main giữ (nhận dạng của Windows): âm báo vẫn phải chờ.
  useEffect(() => (active ? holdAudio() : undefined), [active]);

  const apply = useCallback((spoken: string) => {
    const cur = cb.current.getText();
    if (lastSet.current !== null && cur !== lastSet.current) return; // người dùng đã sửa tay: không ghi đè
    const next = appendDictation(base.current, spoken);
    lastSet.current = next;
    cb.current.setText(next);
  }, []);

  const finish = useCallback(async () => {
    if (!on.current) return;
    on.current = false;
    const r = await window.island.invoke<{ text?: string }>("stt:stop").catch(() => ({ text: "" }));
    if (r.text) apply(r.text);
    setActive(false);
    cb.current.onEnd();
  }, [apply]);

  useEffect(() => window.island.onVoice((ev: SttEvent) => {
    if (ev?.type !== "stt" || !on.current) return;
    if (ev.kind === "text" && ev.text) apply(ev.text);
    else if (ev.kind === "done") void finish();
    else if (ev.kind === "error") { on.current = false; setActive(false); cb.current.onProblem(failureOfReason(ev.reason)); cb.current.onEnd(); }
  }), [apply, finish]);
  useEffect(() => () => { if (on.current) { on.current = false; void window.island.invoke("stt:cancel").catch(() => undefined); } }, []);

  const start = useCallback(async (): Promise<boolean> => {
    base.current = cb.current.getText();
    lastSet.current = null;
    on.current = true;
    setActive(true);
    const r = await window.island.invoke<{ ok: boolean; reason?: string; message?: string }>("stt:start").catch(() => ({ ok: false, reason: "helper", message: "ipc" }));
    if (!r.ok) {
      on.current = false; setActive(false);
      cb.current.onProblem(failureOfReason(r.reason));
      return false;
    }
    return true;
  }, []);

  return { active, start, stop: finish };
}
