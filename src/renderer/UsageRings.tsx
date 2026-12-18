import { useEffect, useState } from "react";
import { liveCodexWindows } from "../core/codex-usage";
import type { UsageInfo, UsageWindow } from "../core/usage";
import { useT } from "./i18n";
import { clock } from "./agents/format";
import { useTe } from "./agents/i18n";
import { resetText } from "./agents/insight-model";
import { api, onEvent } from "./ipc-ns";
import { setVisibleInterval } from "./visible-interval";

const label = (m: number) => (m === 300 ? "5h" : m === 10080 ? "7d" : m === 1440 ? "24h" : m >= 43200 ? "30d" : `${Math.round(m / 60)}h`);

function span(mins: number): string {
  if (mins < 60) return `${Math.max(1, Math.round(mins))}′`;
  const h = Math.floor(mins / 60);
  return h >= 48 ? `${Math.round(h / 24)}d` : `${h}h${String(Math.round(mins % 60)).padStart(2, "0")}`;
}

function Ring({ w, now, agent }: { w: UsageWindow; now: number; agent: string }) {
  const t = useT();
  const { lang, te } = useTe();
  const used = Math.min(100, w.used);
  const R = 11, C = 2 * Math.PI * R;
  const tone = w.used >= 90 ? "hot" : w.used >= 70 ? "warm" : "ok";
  const resetIn = w.resetsAt ? Math.max(0, (w.resetsAt * 1000 - now) / 60_000) : undefined;
  const at = w.resetsAt ? resetText(w.resetsAt, now, lang) : "";
  const tip = [`${label(w.minutes)}: ${Math.round(w.used)}%`, resetIn !== undefined ? `${t("resetsIn")} ${span(resetIn)} (${at})` : "", w.fullIn !== undefined ? `${t("fullIn")} ~${span(w.fullIn)}` : ""].filter(Boolean).join(" · ");
  const aria = [te("usageRingAria", { agent: AGENT_LABEL[agent] ?? agent, win: label(w.minutes), pct: Math.round(w.used) }), resetIn !== undefined ? `${t("resetsIn")} ${span(resetIn)} (${at})` : "", w.fullIn !== undefined ? `${t("fullIn")} ~${span(w.fullIn)}` : ""].filter(Boolean).join(", ");
  return (
    <div className={`ring ${tone}`} title={tip} role="img" aria-label={aria}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
        <circle cx="14" cy="14" r={R} className="ring-bg" />
        <circle cx="14" cy="14" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - used / 100)} transform="rotate(-90 14 14)" />
      </svg>
      <div className="ring-txt"><b>{Math.round(w.used)}%</b><span>{label(w.minutes)}{w.fullIn !== undefined && w.used < 100 ? ` · ${t("fullIn")} ${span(w.fullIn)}` : ""}</span></div>
    </div>
  );
}

const CODEX_POLL = 60_000;
const AGENT_LABEL: Record<string, string> = { claude: "Claude", codex: "Codex" };

/** Kiểm tra dữ liệu từ main (không tin mù): chỉ giữ cửa sổ có số hợp lệ. */
function codexWindows(v: unknown): { windows: UsageWindow[]; updated: number } | null {
  const r = v as Partial<CodexUsageView> | null;
  if (!r || typeof r !== "object" || r.disabled || !Array.isArray(r.windows)) return null;
  const windows = r.windows.filter((w): w is UsageWindow => !!w && Number.isFinite(w.minutes) && w.minutes > 0 && Number.isFinite(w.used) && w.used >= 0);
  if (!windows.length) return null;
  const updated = typeof r.at === "number" ? r.at : typeof r.readAt === "number" ? r.readAt : Date.now();
  return { windows, updated };
}

/** Giới hạn dùng của Codex qua IPC `codex:usage` (main đã lưu đệm 30 s). Không có kênh / tắt / chưa có số → null. */
function useCodexUsage(): UsageInfo | null {
  const [v, setV] = useState<{ windows: UsageWindow[]; updated: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => { api("codex").usage().then((r) => { if (alive) setV(codexWindows(r)); }, () => { if (alive) setV(null); }); };
    load();
    const stopPoll = setVisibleInterval(load, CODEX_POLL);
    let off = () => {};
    try { off = onEvent("codex", "changed", load); } catch { /* kênh chưa có */ }
    return () => { alive = false; stopPoll(); off(); };
  }, []);
  return v ? { agent: "codex", ...v } : null;
}

/** Giới hạn dùng của gói (5 giờ, tuần) cho Claude và Codex. Số cũ hơn 15 phút được đánh dấu mờ. Không có số thì không hiện gì. */
export function UsageRings({ usage, now }: { usage: UsageInfo[]; now: number }) {
  const t = useT();
  const { lang, te } = useTe();
  const codex = useCodexUsage();
  const rows = usage.slice();
  if (codex && !rows.some((u) => u.agent === "codex")) {
    // Cửa sổ đã qua giờ reset thì bỏ (số cũ không còn đúng), "đầy sau…" tính lại theo giờ hiện tại.
    const windows = liveCodexWindows(codex.windows, now);
    if (windows.length) rows.push({ ...codex, windows });
  }
  if (rows.length === 0) return null;
  return (
    <div className="usage">
      {rows.map((u) => (
        <div key={u.agent} className={`usage-row ${now - u.updated > 15 * 60_000 ? "stale" : ""}`}
          title={[te(u.agent === "codex" ? "usageSrcTranscript" : "usageSrcStatusline"), te("usageUpdated", { time: clock(u.updated, lang) }), now - u.updated > 15 * 60_000 ? t("usageStale") : ""].filter(Boolean).join(" · ")}>
          <span className="usage-agent">{AGENT_LABEL[u.agent] ?? u.agent}</span>
          {u.windows.map((w) => <Ring key={w.minutes} w={w} now={now} agent={u.agent} />)}
        </div>
      ))}
    </div>
  );
}
