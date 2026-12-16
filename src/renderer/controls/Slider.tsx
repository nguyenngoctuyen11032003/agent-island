import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { throttle } from "./throttle";

const SEND_EVERY_MS = 80;

/**
 * Thanh trượt mức 0–100: kéo thì thấy ngay (state cục bộ), gửi lệnh tối đa ~12 lần/giây, thả tay gửi giá trị cuối.
 * Phím mũi tên / PageUp/Down / Home/End của input range hoạt động sẵn.
 */
export function LevelSlider({ value, label, disabled, muted, onSend }: { value: number; label: string; disabled?: boolean; muted?: boolean; onSend(v: number): void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const send = useRef(onSend);
  send.current = onSend;
  const t = useMemo(() => throttle((v: number) => send.current(v), SEND_EVERY_MS), []);
  useEffect(() => () => t.flush(), [t]);
  const shown = drag ?? value;
  const end = useCallback(() => { t.flush(); setDrag(null); }, [t]);
  // Sự kiện "change" gốc của input range bắn khi thả tay, kể cả khi thả chuột ngoài thanh trượt (React onChange là "input",
  // còn pointerup không tới nếu con trỏ đã rời): không có nó thanh trượt kẹt ở giá trị kéo và bỏ qua trạng thái thật.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.addEventListener("change", end);
    return () => el.removeEventListener("change", end);
  }, [end]);
  return (
    <span className={`ctl-range ${muted ? "muted" : ""}`}>
      <input ref={input} type="range" min={0} max={100} step={1} value={shown} disabled={disabled} aria-label={label} aria-valuetext={`${shown}%`}
        style={{ ["--p" as string]: `${shown}%` }}
        onChange={(e) => { const v = +e.target.value; setDrag(v); t(v); }}
        onPointerUp={end} onPointerCancel={end} onKeyUp={end} onBlur={end} />
      <output aria-hidden="true">{shown}</output>
    </span>
  );
}
