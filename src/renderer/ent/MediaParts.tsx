import type { LyricsSourceInfo } from "../../core/ent-types";
import { meterBars, METER_SHAPE } from "./audio-model";
import { formatOffset } from "./format";
import { useTe } from "./i18n";
import { stepOffset, type SessionChip } from "./media-model";
import { LYRICS_OFFSET_MAX } from "./settings-model";

/** Bộ chuyển phiên: chip các phiên nhạc/video đang có; bấm để ghim làm chính, "Tự chọn" bỏ ghim. Chỉ dựng khi có > 1 phiên (do người gọi lọc qua sessionChips). */
export function SessionSwitcher({ chips, pinned, failed, onSelect }: { chips: readonly SessionChip[]; pinned: boolean; failed?: boolean; onSelect(id: string | null): void }) {
  const { t } = useTe();
  if (chips.length < 2) return null;
  return (
    <div className="ent-sess" role="group" aria-label={t("sessions")}>
      <div className="ent-sess-list">
        {chips.map((c) => (
          <button key={c.id} type="button" className={`ent-sess-chip${c.active ? " on" : ""}${c.playing ? " playing" : ""}`} aria-pressed={c.active} title={c.title}
            aria-label={t(c.playing ? "sessionPlayingAria" : "sessionAria", { name: c.title })} onClick={() => onSelect(c.id)}>
            <span className="ent-sess-dot" aria-hidden="true" />
            <span className="ent-clip">{c.label}</span>
          </button>
        ))}
        {pinned && <button type="button" className="ent-sess-auto" onClick={() => onSelect(null)}>{t("autoPick")}</button>}
      </div>
      {failed && <div className="ent-err-line" role="alert">{t("sessionFail")}</div>}
    </div>
  );
}

/** Chỉnh lệch lời ±0,5 s: "−" cho lời hiện sớm hơn, "+" cho lời hiện trễ hơn. Giá trị lưu theo bài (media:lyricsOffset). */
export function LyricsOffsetRow({ valueMs, onChange }: { valueMs: number; onChange(ms: number): void }) {
  const { lang, t } = useTe();
  const label = formatOffset(valueMs, lang);
  return (
    <div className="ent-off">
      <div className="ent-off-row" role="group" aria-label={t("offsetGroup")}>
        <span className="ent-off-l">{t("offsetLabel")}</span>
        <button type="button" className="ent-b ent-b-sq" aria-label={t("offsetEarlier")} title={t("offsetEarlier")} disabled={valueMs <= -LYRICS_OFFSET_MAX} onClick={() => onChange(stepOffset(valueMs, -1))}>{"\u2212"}</button>
        <output className="ent-off-v" aria-live="polite" aria-label={t("offsetValue", { v: label })}>{label}</output>
        <button type="button" className="ent-b ent-b-sq" aria-label={t("offsetLater")} title={t("offsetLater")} disabled={valueMs >= LYRICS_OFFSET_MAX} onClick={() => onChange(stepOffset(valueMs, 1))}>+</button>
        {valueMs !== 0 && <button type="button" className="ent-b ent-b-text" onClick={() => onChange(0)}>{t("offsetReset")}</button>}
      </div>
      <p className="ent-hint">{t("offsetHint")}</p>
    </div>
  );
}

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url.replace(/^https?:\/\//, "").split("/")[0] ?? ""; } };

/** Mục "Nguồn lời": liệt kê nguồn (tên, giấy phép, bật/tắt) từ media:lyricsSources. `sources` null = đang tải; undefined lỗi dùng cờ `failed`. */
export function LyricsSourcesList({ sources, failed, onRetry }: { sources: readonly LyricsSourceInfo[] | null; failed?: boolean; onRetry?(): void }) {
  const { t } = useTe();
  return (
    <div className="ent-src">
      <div className="ent-src-h">{t("sourcesTitle")}</div>
      {failed ? (
        <div className="ent-err-line" role="alert">{t("sourcesFail")}{onRetry && <button type="button" className="ent-b ent-b-text" onClick={onRetry}>{t("retry")}</button>}</div>
      ) : sources === null ? (
        <div className="ent-hint" role="status" aria-busy="true">{t("sourcesLoading")}</div>
      ) : sources.length === 0 ? (
        <div className="ent-hint">{t("sourcesEmpty")}</div>
      ) : (
        <ul className="ent-src-list">
          {sources.map((s) => (
            <li key={s.id} className={s.enabled ? "" : "off"}>
              <span className="ent-src-n">{s.name}</span>
              <span className="ent-src-m">{hostOf(s.url)}{s.license ? ` · ${s.license}` : ""}</span>
              <span className={`ent-tag${s.enabled ? " on" : ""}`}>{t(s.enabled ? "sourceOn" : "sourceOff")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sóng âm theo mức đỉnh thật (5 thanh, hình dạng cố định × mức đỉnh). Giảm chuyển động hoặc chưa đo: tĩnh. Không hoạt ảnh tự chạy. */
export function PeakWave({ peak, reduced, size = 22 }: { peak: number; reduced?: boolean; size?: number }) {
  const bars = reduced ? METER_SHAPE.map((k) => Math.round(k * 0.6 * 100) / 100) : meterBars(peak);
  return (
    <span className={`ent-peak${reduced ? " static" : ""}`} style={{ height: size }} aria-hidden="true">
      {bars.map((h, i) => <i key={i} style={{ transform: `scaleY(${h})` }} />)}
    </span>
  );
}
