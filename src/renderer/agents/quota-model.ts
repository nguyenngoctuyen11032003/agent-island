// Mô hình hiển thị khối "Hạn mức" (THUẦN, không React): từ số liệu main trả về + snapshot.usage → các thẻ Claude/Codex sẵn để vẽ.
import { liveCodexWindows } from "../../core/codex-usage";
import type { UsageInfo, UsageWindow } from "../../core/usage";
import type { Lang } from "../i18n";
import { clock } from "./format";
import type { QKey, Tq } from "./quota-i18n";

export type Tone = "ok" | "warn" | "hot";
/** ≥ 80% cảnh báo vàng, ≥ 95% đỏ (luôn kèm chữ "Sắp hết"/"Đã hết", không chỉ màu). */
export const toneOf = (used: number): Tone => (used >= 95 ? "hot" : used >= 80 ? "warn" : "ok");

export function windowName(tq: Tq, minutes: number): string {
  if (minutes === 300) return tq("win5h");
  if (minutes === 1440) return tq("winDay");
  if (minutes === 10080) return tq("winWeek");
  if (minutes >= 43200) return tq("winMonth");
  return tq("winHours", { n: Math.max(1, Math.round(minutes / 60)) });
}

/** 130 phút → "2 giờ 10 phút"; 45 → "45 phút"; 3000 → "2 ngày 2 giờ". */
export function durationText(minutes: number, tq: Tq): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return tq("durM", { m });
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 === 0 ? tq("durH", { h }) : tq("dur", { h, m: m % 60 });
  const d = Math.floor(h / 24);
  return h % 24 === 0 ? tq("durDOnly", { d }) : tq("durD", { d, h: h % 24 });
}

/** Thời điểm đặt lại dạng tuyệt đối: trong 24 giờ chỉ "09:00", xa hơn "thứ Tư 09:00" / "Wed 09:00". */
export function resetClock(resetsAtSec: number, now: number, lang: Lang): string {
  const at = resetsAtSec * 1000;
  if (at - now < 24 * 3_600_000 && new Date(at).getDate() === new Date(now).getDate()) return clock(at, lang);
  const day = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", { weekday: lang === "vi" ? "long" : "short" }).format(new Date(at));
  return `${day.charAt(0).toLowerCase()}${day.slice(1)} ${clock(at, lang)}`;
}

/** Số token gọn: 1,2 triệu / 480 nghìn (vi), 1.2M / 480K (en). */
export function tokenText(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US", { notation: "compact", compactDisplay: lang === "vi" ? "long" : "short", maximumFractionDigits: 1 }).format(Math.max(0, Math.round(n)));
}

export interface BarView {
  key: string;
  label: string;
  used: number;
  pct: number;
  /** 0–100 cho chiều rộng thanh. */
  width: number;
  tone: Tone;
  /** "Sắp hết" / "Đã hết" khi ≥ 80% (chữ đi kèm màu). */
  flag?: string;
  rel?: string;
  abs?: string;
  fullIn?: string;
  aria: string;
  valueText: string;
}

export interface TokensView { today: string; h5: string; d7: string; empty: boolean }
export type CardMode = "exact" | "estimate" | "empty" | "off";
export type CardAction = "enable" | "chain" | "disable";
export interface CardView {
  agent: "claude" | "codex";
  name: string;
  mode: CardMode;
  bars: BarView[];
  tokens: TokensView | null;
  /** Một dòng hướng dẫn mỗi phần tử (khóa i18n + biến). */
  hints: Array<{ k: QKey; vars?: Record<string, string | number> }>;
  action?: CardAction;
  /** epoch ms của số % thật. */
  updated?: number;
  stale: boolean;
  source?: QKey;
  tokensSource: QKey;
  /** Chú thích riêng của hàng token ("Hôm nay là token đã dùng, không phải hạn mức"). */
  note?: QKey;
}

const STALE_MS = 15 * 60_000;

function barOf(agentName: string, w: UsageWindow, i: number, now: number, lang: Lang, tq: Tq): BarView {
  const used = Math.max(0, w.used);
  const pct = Math.round(used);
  const tone = toneOf(used);
  const label = windowName(tq, w.minutes);
  const resetMin = w.resetsAt !== undefined ? Math.max(0, (w.resetsAt * 1000 - now) / 60_000) : undefined;
  const rel = resetMin !== undefined ? tq("resetsIn", { t: durationText(resetMin, tq) }) : undefined;
  const abs = w.resetsAt !== undefined ? tq("resetsAt", { at: resetClock(w.resetsAt, now, lang) }) : undefined;
  const fullIn = w.fullIn !== undefined && used < 100 ? tq("fullIn", { t: durationText(w.fullIn, tq) }) : undefined;
  const flag = used >= 100 ? tq("full") : used >= 80 ? tq("nearFull") : undefined;
  const valueText = [tq("barValue", { pct }), rel, abs, fullIn].filter(Boolean).join(", ");
  return {
    key: `${w.minutes}-${i}`, label, used, pct, width: Math.min(100, used), tone, ...(flag ? { flag } : {}),
    ...(rel ? { rel } : {}), ...(abs ? { abs } : {}), ...(fullIn ? { fullIn } : {}),
    aria: tq("barAria", { agent: agentName, win: label, pct }), valueText,
  };
}

/** Cửa sổ còn hiệu lực, sắp theo độ dài tăng dần. */
const liveSorted = (ws: UsageWindow[], now: number): UsageWindow[] => {
  const s = liveCodexWindows(ws, now).slice().sort((a, b) => a.minutes - b.minutes);
  // Gọn: chỉ hai thanh = cửa sổ ngắn nhất (5 giờ/ngày) và cửa sổ tuần (không có tuần thì cửa sổ dài nhất).
  if (s.length <= 2) return s;
  return [s[0]!, s.find((w) => w.minutes === 10080) ?? s[s.length - 1]!];
};

function tokensOf(l: QuotaLocalView | null, scanning: boolean, lang: Lang, tq: Tq): TokensView | null {
  if (!l) return scanning ? { today: tq("tokCalc"), h5: tq("tokCalc"), d7: tq("tokCalc"), empty: false } : null;
  return { today: tokenText(l.today, lang), h5: tokenText(l.h5, lang), d7: tokenText(l.d7, lang), empty: l.today === 0 && l.h5 === 0 && l.d7 === 0 };
}

export interface BuildInput {
  /** snapshot.usage (số sống của status line Claude, nếu có). */
  usage: UsageInfo[];
  quota: QuotaViewData | null;
  now: number;
  lang: Lang;
  tq: Tq;
}

export function buildCards(i: BuildInput): CardView[] {
  const { now, lang, tq, quota } = i;
  const scanning = !!quota?.scanning;
  const out: CardView[] = [];

  /* ---------------- Claude ---------------- */
  {
    const live = i.usage.find((u) => u.agent === "claude");
    const savedInfo = quota?.claude.saved ?? null;
    const exact = live && live.windows.length ? { windows: live.windows, updated: live.updated, source: "srcStatusline" as QKey }
      : savedInfo ? { windows: savedInfo.windows, updated: savedInfo.updated, source: "srcSaved" as QKey } : null;
    const windows = exact ? liveSorted(exact.windows, now) : [];
    const bars = windows.map((w, k) => barOf("Claude", w, k, now, lang, tq));
    const tokens = tokensOf(quota?.claude.local ?? null, scanning, lang, tq);
    const sl = quota?.claude.statusline;
    const hints: CardView["hints"] = [];
    let action: CardAction | undefined;
    if (bars.length === 0) {
      if (!sl) hints.push({ k: "hintClaudeWait" });
      else if (sl.state === "none") { hints.push({ k: "hintClaudeNone" }); action = "enable"; }
      else if (sl.state === "foreign") { hints.push({ k: "hintClaudeForeign" }); action = "chain"; }
      else if (sl.state === "unsupported") hints.push({ k: "hintClaudeUnsupported" });
      else if (sl.state === "error") hints.push({ k: "hintClaudeError", vars: { msg: (sl.message ?? "").slice(0, 120) } });
      else { hints.push({ k: "hintClaudeWait" }); if (sl.state === "chained") action = "disable"; }
      if (!tokens && quota && !scanning) hints.push({ k: "hintClaudeNoLocal" });
    } else if (sl?.state === "chained") action = "disable";
    else if (sl?.state === "none") action = "enable";
    const updated = exact?.updated;
    out.push({
      agent: "claude", name: "Claude", bars, tokens, hints, ...(action ? { action } : {}),
      mode: bars.length ? "exact" : tokens && !tokens.empty ? "estimate" : "empty",
      ...(updated !== undefined ? { updated } : {}),
      stale: updated !== undefined && now - updated > STALE_MS,
      ...(exact ? { source: exact.source } : {}),
      tokensSource: "tokClaudeSrc",
    });
  }

  /* ---------------- Codex ---------------- */
  {
    const c = quota?.codex;
    if (c?.disabled) {
      out.push({ agent: "codex", name: "Codex", bars: [], tokens: null, hints: [{ k: "codexOff" }], mode: "off", stale: false, tokensSource: "tokCodexSrc" });
    } else {
      const windows = liveSorted(c?.windows ?? [], now);
      const bars = windows.map((w, k) => barOf("Codex", w, k, now, lang, tq));
      // Codex luôn có hàng "Hôm nay": chưa quét xong thì "đang tính…", quét xong mà không có gì thì 0.
      const local = c?.local ?? (c && !scanning ? { today: 0, h5: 0, d7: 0, cacheRead7d: 0, last: 0 } : null);
      const tokens = tokensOf(local, scanning, lang, tq);
      const updated = c?.at;
      const hints: CardView["hints"] = bars.length === 0 ? [{ k: "hintCodexWait" }] : [];
      out.push({
        agent: "codex", name: "Codex", bars, tokens, hints, note: "codexDayNote",
        mode: bars.length ? "exact" : tokens && !tokens.empty ? "estimate" : "empty",
        ...(updated !== undefined ? { updated } : {}),
        stale: updated !== undefined && now - updated > STALE_MS,
        ...(bars.length ? { source: "srcCodex" as QKey } : {}),
        tokensSource: "tokCodexSrc",
      });
    }
  }
  return out;
}
