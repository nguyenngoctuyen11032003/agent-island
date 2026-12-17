import { useEffect, useState } from "react";
import type { BreakKind, GameHudData } from "../../core/ent-types";
import { Icon } from "../icons";
import { game } from "./client";
import { clipText } from "./format";
import { dueBreaks, fpsUnsupported, hudRows, hudSources, SNOOZE_MINUTES, type BreakItem, type HudKey } from "./game-model";
import { useEntSettings, useGame, useNow, useVisible, type LoadStatus } from "./hooks";
import { teMaybe, useTe, type EntKey } from "./i18n";
import { hoursMinutes } from "./format";

const HUD_LABEL: Record<HudKey, EntKey> = { cpu: "hud_cpu", cpuTemp: "hud_cpuTemp", gpu: "hud_gpu", gpuTemp: "hud_gpuTemp", ramPct: "hud_ramPct", vramPct: "hud_vramPct", fps: "hud_fps" };

/** HUD hiệu năng (thuần). Trường thiếu thì ẨN (không "0"/"--"); có dòng nguồn số và dòng "FPS chưa hỗ trợ". */
export function GameHudView({ hud, status = "ready" }: { hud: GameHudData | null | undefined; status?: LoadStatus }) {
  const { lang, t } = useTe();
  const rows = hudRows(hud, lang);
  const groups = hudSources(rows);
  const srcText = groups.map((g) => {
    const label = teMaybe(lang, `src_${g.source.replace(/-/g, "_")}`) ?? clipText(g.source, 24);
    return `${g.keys.map((k) => t(HUD_LABEL[k])).join(", ")}: ${label}`;
  }).join(" · ");
  return (
    <section className="ent-hud" aria-label={t("hudTitle")}>
      <header className="ent-h"><b>{t("hudTitle")}</b></header>
      {rows.length > 0 ? (
        <dl className="ent-hud-grid">
          {rows.map((r) => (
            <div key={r.key} className="ent-hud-c">
              <dt>{t(HUD_LABEL[r.key])}</dt>
              <dd>{r.value}</dd>
              {r.pct !== undefined && <span className="ent-bar" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(100, Math.max(0, r.pct)) / 100})` }} /></span>}
            </div>
          ))}
        </dl>
      ) : (
        <div className="ent-hint" role="status" aria-busy={status === "loading" || !hud}>{t(hud ? "hudNone" : status === "error" ? "loadError" : "hudWaiting")}</div>
      )}
      {srcText && <p className="ent-note">{t("hudSource", { list: srcText })}</p>}
      {fpsUnsupported(hud) && <p className="ent-note">{t("hudNoFps")}</p>}
    </section>
  );
}

export interface GameHudProps {
  /** Island đang bung. Thu gọn thì không dựng và không đọc số. */
  expanded?: boolean;
  /** Mặc định đọc EntSettings.game.hud; người dùng chưa bật thì không dựng, không gọi game:hud. */
  enabled?: boolean;
}

/** HUD hiệu năng có dữ liệu thật. Chỉ dựng và chỉ bật việc đọc số (game:hud) khi người dùng bật VÀ island bung VÀ cửa sổ nhìn thấy. */
export function GameHud({ expanded = true, enabled }: GameHudProps) {
  const { settings } = useEntSettings(enabled === undefined);
  const on = enabled ?? settings.game.hud;
  const visible = useVisible();
  const want = on && expanded && visible;
  const g = useGame(on && expanded);
  useEffect(() => {
    if (!want) return;
    void Promise.resolve().then(() => game.hud(true)).catch(() => undefined);
    return () => { void Promise.resolve().then(() => game.hud(false)).catch(() => undefined); };
  }, [want]);
  if (!on || !expanded) return null;
  return <GameHudView hud={g.data?.hud} status={g.status} />;
}

export interface BreakActions { done(kind: BreakKind): Promise<boolean>; snooze(kind: BreakKind, minutes: number): Promise<boolean> }
const BREAK_ICON: Record<BreakKind, string> = { water: "coffee", eyes: "focus", rest: "moon" };

/** Thẻ nhắc nghỉ (thuần). `items` đã lọc bằng dueBreaks (không đang chơi, có việc đến hạn). */
export function BreakCardsView({ items, actions, failed }: { items: readonly BreakItem[]; actions: BreakActions; failed?: boolean }) {
  const { t } = useTe();
  if (items.length === 0) return null;
  return (
    <div className="ent-breaks" role="region" aria-label={t("breaksTitle")}>
      {items.map((b) => {
        const title = t(`break_${b.kind}` as EntKey);
        return (
          <article key={b.kind} className={`ent-brk ${b.kind}`}>
            <div className="ent-brk-h"><Icon name={BREAK_ICON[b.kind]} size={18} /><b>{title}</b></div>
            <p className="ent-brk-b">{t(`breakBody_${b.kind}` as EntKey)}{b.overdueMin > 0 && <span className="ent-brk-late"> {t("breakLate", { n: b.overdueMin })}</span>}</p>
            <div className="ent-brk-a">
              <button type="button" className="ent-b ent-b-ok" aria-label={t("breakDoneAria", { name: title })} onClick={() => void actions.done(b.kind)}>{t("breakDone")}</button>
              {SNOOZE_MINUTES.map((m) => <button key={m} type="button" className="ent-b" aria-label={t("breakSnoozeAria", { name: title, n: m })} onClick={() => void actions.snooze(b.kind, m)}>{t("breakSnooze", { n: m })}</button>)}
            </div>
          </article>
        );
      })}
      {failed && <div className="ent-err-line" role="alert">{t("actionFail")}</div>}
    </div>
  );
}

/** Nhắc nghỉ có dữ liệu thật: chỉ hiện khi KHÔNG đang chơi và có việc đến hạn. Bấm là ẩn ngay (lạc quan), main từ chối thì thẻ trở lại. */
export function BreakCards() {
  const g = useGame();
  const now = useNow(30_000);
  const [hidden, setHidden] = useState<ReadonlySet<BreakKind>>(new Set());
  const [failed, setFailed] = useState(false);
  const run = async (kind: BreakKind, fn: () => Promise<boolean>) => {
    setFailed(false);
    setHidden((h) => new Set(h).add(kind));
    let ok = false;
    try { ok = await fn(); } catch { ok = false; }
    if (!ok) { setFailed(true); setHidden((h) => { const n = new Set(h); n.delete(kind); return n; }); }
  };
  const actions: BreakActions = { done: (k) => { void run(k, () => game.doneBreak(k)); return Promise.resolve(true); }, snooze: (k, m) => { void run(k, () => game.snoozeBreak(k, m)); return Promise.resolve(true); } };
  return <BreakCardsView items={dueBreaks(g.data, now, hidden)} actions={actions} failed={failed} />;
}

/** Dòng tóm tắt "Đã chơi X giờ Y phút" cho thẻ sau game. `ms` ≤ 0 → không dựng. */
export function PlayDigestLine({ ms, name }: { ms: number; name?: string }) {
  const { t } = useTe();
  if (!(ms > 0)) return null;
  const p = hoursMinutes(ms);
  const time = !p ? t("time_lt1m") : p.h > 0 && p.m > 0 ? t("time_hm", { h: p.h, m: p.m }) : p.h > 0 ? t("time_h", { h: p.h }) : t("time_m", { m: p.m });
  const clean = name?.trim();
  return <p className="ent-digest" role="status">{clean ? t("playedNamed", { name: clipText(clean, 32), time }) : t("played", { time })}</p>;
}

/** PlayDigestLine với số liệu thật hôm nay (game:state). */
export function PlayDigest() {
  const g = useGame();
  return <PlayDigestLine ms={g.data?.todayMs ?? 0} {...(g.data?.current?.name ? { name: g.data.current.name } : {})} />;
}
