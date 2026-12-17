import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { THEMES, themeOf } from "./themes";
import { Wave } from "./Wave";

/**
 * Lưới chủ đề: mỗi ô là island thu nhỏ đúng màu thật (viên thuốc + thẻ mở rộng).
 * Chọn là đổi ngay trên giao diện (không chờ lưu xong), viền chọn mang đúng màu của chủ đề đó.
 */
export function ThemePicker({ value, lang, onPick }: { value: string; lang: "vi" | "en"; onPick(id: string): void }) {
  const [picked, setPicked] = useState(value);
  useEffect(() => setPicked(value), [value]);
  const pick = (id: string) => { if (id === picked) return; setPicked(id); onPick(id); };
  const move = (dir: number) => { const i = THEMES.findIndex((t) => t.id === picked); const n = THEMES[(i + dir + THEMES.length) % THEMES.length]!; pick(n.id); document.getElementById(`theme-${n.id}`)?.focus(); };
  return (
    <div className="themes v2" role="radiogroup" aria-label={lang === "vi" ? "Chủ đề màu" : "Theme"}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); } if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); } }}>
      {THEMES.map((t) => {
        const on = picked === t.id;
        return (
          <button key={t.id} id={`theme-${t.id}`} role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={`theme ${on ? "on" : ""}`}
            style={{ ["--t-acc" as string]: t.accent, ["--t-acc2" as string]: t.accent2 }} onClick={() => pick(t.id)}>
            <span className="mini" style={{ background: `radial-gradient(130% 90% at 50% 0%, color-mix(in srgb, ${t.accent} 30%, ${t.bg}) 0%, ${t.bg} 70%)` }}>
              <span className="mini-pill" style={{ background: t.bg }}>
                <span className="mp-dot" style={{ background: `linear-gradient(135deg, ${t.accent}, ${t.accent2})` }} />
                <span className="mp-line" style={{ background: `color-mix(in srgb, ${t.accent} 55%, transparent)` }} />
                <span style={{ color: t.accent, display: "inline-flex" }}><Wave active={on} bars={3} size={10} /></span>
              </span>
              <span className="mini-card" style={{ background: t.card }}>
                <i style={{ background: `linear-gradient(135deg, ${t.accent}, ${t.accent2})` }} />
                <span className="mc-lines"><b style={{ background: "rgba(255,255,255,.75)" }} /><b style={{ background: "rgba(255,255,255,.28)", width: "60%" }} /></span>
                <span className="mc-tg" style={{ background: t.accent }} />
              </span>
            </span>
            <span className="t-foot">
              <span className="swatch" style={{ background: `linear-gradient(135deg, ${t.accent} 50%, ${t.accent2} 50%)` }} />
              <span className="name">{themeOf(t.id)[lang]}</span>
              {on && <span className="t-check" aria-hidden="true"><Icon name="tick" size={10} /></span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
