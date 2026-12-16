import type { PeekData } from "../core/peek-rules";
import { useT, type Key } from "./i18n";
import { Icon } from "./icons";

/**
 * Thân của một peek (Agent F): icon + chữ + thanh mức cho âm lượng/pin.
 * Island hiện peek bằng summary có sẵn; người tích hợp cắm component này vào notice khi activity.key === "peek"
 * (dữ liệu: activity.data là PeekData). Xem NOTES/peeks-media.md › YÊU CẦU CHO NGƯỜI TÍCH HỢP.
 */
export function PeekView({ data }: { data: PeekData }) {
  const t = useT();
  const tk = (k: string) => t(k as Key);
  const v = peekVisual(data);
  const text = v.textKey ? tk(v.textKey) : v.text;
  return (
    <div className={`peek peek-${data.kind}`} role="status">
      <span className="peek-ic"><Icon name={v.icon} size={16} /></span>
      <span className="peek-tx" title={text}>{text}</span>
      {v.level !== undefined && (
        <span className="peek-bar" role="meter" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v.level}>
          <i style={{ transform: `scaleX(${v.level / 100})` }} />
        </span>
      )}
      {v.level !== undefined && <span className="peek-num" aria-hidden="true">{v.level}%</span>}
    </div>
  );
}

/** Ánh xạ thuần PeekData → icon / chữ / mức (test ở tests/peeks-media/peek-view.test.ts). */
export function peekVisual(d: PeekData): { icon: string; text?: string; textKey?: string; level?: number } {
  switch (d.kind) {
    case "volume": return { icon: "speaker", textKey: d.muted ? "peeks.muted" : "peeks.volumeLevel", level: d.muted ? 0 : clamp(d.level) };
    case "power": return { icon: "battery", textKey: d.plugged ? "peeks.pluggedIn" : "peeks.unplugged", ...(d.pct !== undefined ? { level: clamp(d.pct) } : {}) };
    case "audio": return { icon: "speaker", text: d.name };
    case "lock": return { icon: "keyboard", textKey: `peeks.${d.lock}${d.on ? "On" : "Off"}` };
  }
}

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
