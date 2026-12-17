import type { Activity } from "../core/activity";
import { Icon } from "./icons";

const TONE: Record<string, string> = { run: "var(--ai-info)", wait: "var(--ai-warning)", done: "var(--ai-success)", warn: "var(--ai-stale)", danger: "var(--ai-danger)", info: "var(--accent, var(--ai-accent))" };

export function Countdown({ to, now }: { to: number; now: number }) {
  const s = Math.max(0, Math.round((to - now) / 1000));
  return <span className="mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

export function Chip({ a, now }: { a: Activity; now: number }) {
  const c = TONE[a.summary.tone ?? "info"];
  return (
    <span className="chip-act" style={{ color: c }}>
      <Icon name={a.summary.icon} size={14} />
      <span className="chip-text">{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>
    </span>
  );
}
