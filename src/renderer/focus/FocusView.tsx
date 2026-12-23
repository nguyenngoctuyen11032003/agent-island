import { useState, type ReactNode } from "react";
import type { FocusSessionState, FocusSettings, FocusStats } from "../../core/m8-types";
import { Button, Chip } from "../design";
import { Icon } from "../icons";
import type { Lang } from "../i18n";
import type { Tl } from "./i18n";
import { fmtClock, fmtDuration, goalProgress, msLeft, parseMinutes, taskLabel, weekChart, weekdayLabels } from "./model";
import { isRealKey } from "../i18n/ime";
import { Ticks } from "../viz";

export interface FocusSuggestion { id?: string; title: string }
export type LoadState = "loading" | "ready" | "error";

export interface FocusViewProps {
  t: Tl;
  lang: Lang;
  status: LoadState;
  state: FocusSessionState;
  stats: FocusStats | null;
  now: number;
  settings: FocusSettings;
  suggestions: FocusSuggestion[];
  /** Nội dung ô tên việc / số phút (do container giữ). */
  task: string;
  minutes: number;
  error?: string | null;
  busy?: boolean;
  /** Gắn vào ô nhập để xin bàn phím cho island (container truyền useKeyboardGrab). */
  taskRef?: React.Ref<HTMLInputElement>;
  onTaskFocus?(): void;
  onTask(v: string): void;
  onTaskCommit(): void;
  onMinutes(n: number): void;
  onStart(): void;
  onStop(): void;
  onPick(s: FocusSuggestion): void;
  onRetry(): void;
}

/** `quiet`: tiêu đề chỉ cho trình đọc màn hình (nội dung tự nói rõ). */
function Block({ id, title, quiet, children }: { id: string; title: string; quiet?: boolean; children: ReactNode }) {
  return (
    <section className="fcs-block" aria-labelledby={id}>
      <h4 id={id} className={quiet ? "fcs-h fcs-sr" : "fcs-h"}>{title}</h4>
      {children}
    </section>
  );
}

/**
 * Giao diện Tập trung (thuần, nhận mọi thứ qua props nên test được bằng renderToStaticMarkup).
 * Đồng hồ + tên việc + nút bắt đầu/dừng, mục tiêu ngày, biểu đồ 7 ngày bằng SVG, việc làm nhiều nhất, gợi ý từ việc cần làm.
 */
export function FocusView(p: FocusViewProps) {
  const { t, state, stats, settings } = p;
  // Chữ đang gõ trong ô phút (cho phép để trống rồi gõ lại); rời ô thì về giá trị đã kẹp.
  const [draft, setDraft] = useState<string | null>(null);
  const running = state.phase !== "idle";
  const phaseText = state.phase === "focus" ? t("phaseFocus") : state.phase === "break" ? t("phaseBreak") : t("phaseIdle");
  const left = msLeft(state, p.now);
  const goal = goalProgress(stats?.todayMs ?? 0, settings.dailyGoalMin);
  const chart = weekChart(stats?.last7 ?? [], settings.dailyGoalMin);
  const labels = weekdayLabels(p.now, p.lang);
  const weekList = (stats?.last7 ?? []).map((ms, i) => `${labels[i]} ${fmtDuration(ms, t)}`).join(", ");

  if (p.status === "loading") return <section className="fcs" aria-busy="true" aria-label={t("title")}><p className="fcs-note">…</p></section>;
  if (p.status === "error") {
    return (
      <section className="fcs" aria-label={t("title")}>
        <div className="fcs-err" role="alert"><span>{t("loadError")}</span><Button size="sm" onClick={p.onRetry}>{t("retry")}</Button></div>
      </section>
    );
  }

  const sugs = settings.askTask ? p.suggestions : [];
  return (
    <section className="fcs" aria-label={t("title")}>
      <header className="fcs-head">
        <h3 className="fcs-title">{t("title")}</h3>
        <span className={`fcs-phase is-${state.phase}`}>{phaseText}</span>
      </header>

      {!settings.enabled && <p className="fcs-warn" role="status">{t("disabled")}</p>}

      <div className={`fcs-clock${running ? ` is-${state.phase}` : ""}`}>
        <span className="fcs-time" role="timer" aria-live="off" aria-label={running ? t("clock", { t: fmtClock(left) }) : undefined}>
          {running ? fmtClock(left) : fmtClock(p.minutes * 60_000)}
        </span>
        {running && state.endsAt > state.startedAt && <Ticks value={1 - left / (state.endsAt - state.startedAt)} n={48} tall />}
        {running && state.phase === "focus" && state.task && <span className="fcs-now-task">{state.task}</span>}
      </div>

      <div className="fcs-task">
        <label className="fcs-label" htmlFor="fcs-task-input">{t("taskLabel")}</label>
        <input id="fcs-task-input" ref={p.taskRef} className="fcs-input" aria-label={t("taskLabel")} type="text" value={p.task} maxLength={80} placeholder={t("taskPlaceholder")} autoComplete="off" spellCheck={false}
          disabled={state.phase === "break"}
          onFocus={p.onTaskFocus} onChange={(e) => p.onTask(e.target.value)} onBlur={p.onTaskCommit}
          onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); if (running) p.onTaskCommit(); else p.onStart(); } }} />
      </div>

      <div className="fcs-actions">
        {running ? (
          <>
            <Button variant="secondary" icon="stop" onClick={p.onStop} loading={p.busy} aria-label={t("stopAria")}>{t("stop")}</Button>
            <span className="fcs-hint">{t("stopHint")}</span>
          </>
        ) : (
          <>
            <Button variant="primary" icon="play" onClick={p.onStart} loading={p.busy} disabled={!settings.enabled} aria-label={t("startAria", { m: p.minutes })}>{t("start")}</Button>
            <label className="fcs-mins">
              <span className="fcs-sr">{t("minutesLabel")}</span>
              <input className="fcs-input fcs-input-num" type="number" inputMode="numeric" min={1} max={600} step={1} value={draft ?? p.minutes} aria-label={t("minutesLabel")} title={t("minutesLabel")}
                onFocus={p.onTaskFocus} onBlur={() => setDraft(null)} onChange={(e) => { setDraft(e.target.value); const n = parseMinutes(e.target.value); if (n !== null) p.onMinutes(n); }}
                onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); setDraft(null); p.onStart(); } }} />
            </label>
          </>
        )}
      </div>
      {p.error && <p className="fcs-err-line" role="alert">{p.error}</p>}

      {sugs.length > 0 && (
        <Block id="fcs-sug-h" title={t("suggestionsTitle")} quiet>
          <ul className="fcs-sugs" role="list">
            {sugs.map((s, i) => <li key={s.id ?? `${i}-${s.title}`}><Chip icon="check" title={t("suggestionPick", { title: s.title })} onClick={() => p.onPick(s)}>{s.title}</Chip></li>)}
          </ul>
        </Block>
      )}

      {state.phase === "focus" && state.blockedApps.length > 0 && <p className="fcs-note">{t("blockedNow", { apps: state.blockedApps.join(", ") })}</p>}

      <Block id="fcs-goal-h" title={t("goalTitle")}>
        {goal.hasGoal ? (
          <>
            <div className="fcs-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.pct} aria-label={t("goalAria", { pct: goal.pct })}>
              <Ticks value={goal.pct / 100} n={48} />
            </div>
            <p className="fcs-note">
              {goal.reached ? <><Icon name="check" size={14} /> {t("goalReached")}</> : t("goalProgress", { done: fmtDuration(stats?.todayMs ?? 0, t), goal: fmtDuration(settings.dailyGoalMin * 60_000, t) })}
              {" · "}{t("sessionsToday", { n: stats?.sessionsToday ?? 0 })}
            </p>
          </>
        ) : (
          <p className="fcs-note">{t("goalNone")} {t("sessionsToday", { n: stats?.sessionsToday ?? 0 })}</p>
        )}
      </Block>

      {settings.weeklyStats && stats && stats.weekMs > 0 && (
        <Block id="fcs-week-h" title={t("weekTitle")}>
          <svg className="fcs-chart" viewBox={`0 0 ${chart.w} ${chart.h}`} role="img" aria-label={t("weekAria", { list: weekList })} preserveAspectRatio="xMidYMid meet">
            <title>{t("weekAria", { list: weekList })}</title>
            {chart.goalY !== undefined && <line className="fcs-goal-line" x1={0} x2={chart.w} y1={chart.goalY} y2={chart.goalY}><title>{t("weekGoalLine", { t: fmtDuration(settings.dailyGoalMin * 60_000, t) })}</title></line>}
            {chart.bars.map((b, i) => (
              <g key={i}>
                {b.h > 0 && <rect className={`fcs-col${b.today ? " is-today" : ""}`} x={b.x} y={b.y} width={b.w} height={b.h} rx={1.5}><title>{`${labels[i]}: ${fmtDuration(b.ms, t)}`}</title></rect>}
                <text className={`fcs-axis${b.today ? " is-today" : ""}`} x={b.x + b.w / 2} y={chart.h - 4} fontSize={7} textAnchor="middle" aria-hidden="true">{labels[i]}</text>
              </g>
            ))}
          </svg>
          <p className="fcs-note">{t("weekTotal", { t: fmtDuration(stats.weekMs, t) })}</p>
          {stats.byTask.length > 0 && (
            <>
              <h5 className="fcs-h2">{t("byTaskTitle")}</h5>
              <ul className="fcs-tasks" role="list">
                {stats.byTask.slice(0, 5).map((x) => <li key={x.task || "(none)"} className="fcs-task-row"><span className="fcs-task-name">{taskLabel(x.task, t)}</span><span className="fcs-task-ms">{fmtDuration(x.ms, t)}</span></li>)}
              </ul>
            </>
          )}
        </Block>
      )}
    </section>
  );
}
