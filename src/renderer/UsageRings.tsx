import type { UsageInfo, UsageWindow } from "../core/usage";
import { useT } from "./i18n";

const label = (m: number) => (m === 300 ? "5h" : m === 10080 ? "7d" : m === 1440 ? "24h" : m >= 43200 ? "30d" : `${Math.round(m / 60)}h`);

function span(mins: number): string {
  if (mins < 60) return `${Math.max(1, Math.round(mins))}′`;
  const h = Math.floor(mins / 60);
  return h >= 48 ? `${Math.round(h / 24)}d` : `${h}h${String(Math.round(mins % 60)).padStart(2, "0")}`;
}

function Ring({ w, now }: { w: UsageWindow; now: number }) {
  const t = useT();
  const used = Math.min(100, w.used);
  const R = 11, C = 2 * Math.PI * R;
  const tone = w.used >= 90 ? "hot" : w.used >= 70 ? "warm" : "ok";
  const resetIn = w.resetsAt ? Math.max(0, (w.resetsAt * 1000 - now) / 60_000) : undefined;
  const tip = [`${label(w.minutes)}: ${Math.round(w.used)}%`, resetIn !== undefined ? `${t("resetsIn")} ${span(resetIn)}` : "", w.fullIn !== undefined ? `${t("fullIn")} ~${span(w.fullIn)}` : ""].filter(Boolean).join(" · ");
  return (
    <div className={`ring ${tone}`} title={tip}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
        <circle cx="14" cy="14" r={R} className="ring-bg" />
        <circle cx="14" cy="14" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - used / 100)} transform="rotate(-90 14 14)" />
      </svg>
      <div className="ring-txt"><b>{Math.round(w.used)}%</b><span>{label(w.minutes)}{w.fullIn !== undefined && w.used < 100 ? ` · ${t("fullIn")} ${span(w.fullIn)}` : ""}</span></div>
    </div>
  );
}

/** Giới hạn dùng của gói (5 giờ, tuần). Số cũ hơn 15 phút được đánh dấu mờ. */
export function UsageRings({ usage, now }: { usage: UsageInfo[]; now: number }) {
  const t = useT();
  if (usage.length === 0) return null;
  return (
    <div className="usage">
      {usage.map((u) => (
        <div key={u.agent} className={`usage-row ${now - u.updated > 15 * 60_000 ? "stale" : ""}`} title={now - u.updated > 15 * 60_000 ? t("usageStale") : undefined}>
          <span className="usage-agent">{u.agent === "claude" ? "Claude" : u.agent}</span>
          {u.windows.map((w) => <Ring key={w.minutes} w={w} now={now} />)}
        </div>
      ))}
    </div>
  );
}
