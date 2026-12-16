import type { SessionView } from "../core/types";
import { actionText, duration, elapsed, SOURCE_LABEL, tokens } from "./format";
import { useT } from "./i18n";
import { FocusIcon, StateIcon } from "./icons";

export function Timeline({ s, now, onFocus }: { s: SessionView; now: number; onFocus(e: React.MouseEvent): void }) {
  const t = useT();
  const items = [...s.timeline].reverse().slice(0, 60);
  return (
    <div className="timeline">
      <div className="t-head">
        <StateIcon state={s.state} size={18} />
        <div className="grow">
          <div className="title">{s.displayName}<span className="src">{SOURCE_LABEL[s.source]}</span></div>
          <div className="sub">{s.title ?? s.taskTitle ?? s.cwd}</div>
        </div>
        <button className="btn small" onClick={onFocus}><FocusIcon /> {t("focus")}</button>
      </div>
      <div className="stats">
        <span>{t(s.state)} · {elapsed(s, now)}</span>
        <span>{s.stats.toolCalls} {t("tlTools")}</span>
        <span>{s.stats.filesEdited} {t("tlFiles")}</span>
        <span>{tokens(s.stats.tokens)} {t("tlTokens")}</span>
        <span>{duration((s.endedAt ?? now) - s.startedAt)} {t("tlTotal")}</span>
      </div>
      {s.state === "waiting" && <div className="banner warn">{actionText(s, now, t)}</div>}
      <ol className="steps">
        {items.length === 0 && <li className="step muted">{t("noSteps")}</li>}
        {items.map((it) => {
          const dur = it.endTs ? it.endTs - it.ts : it.open ? now - it.ts : undefined;
          return (
            <li key={it.id} className={`step ${it.kind} ${it.ok === false ? "fail" : ""}`} style={{ paddingLeft: 8 + it.depth * 18 }}>
              <span className="dot" />
              <span className="label" title={it.label}>{it.label}</span>
              {it.link && <button className="step-open" title={it.link} aria-label="open" onClick={(e) => { e.stopPropagation(); void window.island.invoke("open:link", it.link); }}>↗</button>}
              <span className="dur">{dur !== undefined ? duration(dur) : ""}{it.open ? " …" : ""}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
