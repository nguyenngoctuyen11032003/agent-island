// Mô tả một cảnh báo phiên bằng chữ (thuần): chỉ dùng số liệu có trong SessionInsight và snap.usage, kèm nguồn dữ liệu và độ trễ.
import type { SessionInsight } from "../../core/agent-types";
import type { UsageInfo, UsageWindow } from "../../core/usage";
import type { Lang } from "../i18n";
import { ageText, clock, minText, windowLabel } from "./format";
import type { Te } from "./i18n";

export interface InsightDescribeCtx {
  te: Te;
  lang: Lang;
  now: number;
  usage: UsageInfo[];
  /** Tên hiển thị của phiên (đã tính tên người dùng đặt). */
  nameOf(sessionId: string): string;
}

export interface InsightView {
  id: string;
  kind: SessionInsight["kind"];
  sessionId: string;
  sessionName: string;
  tone: "warn" | "crit";
  title: string;
  /** Câu bổ sung (giờ đặt lại, lời khuyên…); rỗng nếu không có điều gì có thật để nói. */
  hint: string;
  /** "Từ status line…, cập nhật lúc 14:05 (7 phút trước)". */
  source: string;
}

/** "agent:phút" (detail của cảnh báo hạn mức) → cửa sổ tương ứng trong snap.usage. */
export function usageWindowOf(detail: string | undefined, usage: UsageInfo[]): { agent: string; w?: UsageWindow; minutes: number } | null {
  const m = /^([a-z]+):(\d+)$/.exec(detail ?? "");
  if (!m) return null;
  const minutes = Number(m[2]);
  return { agent: m[1]!, minutes, w: usage.find((u) => u.agent === m[1])?.windows.find((x) => x.minutes === minutes) };
}

/** Giờ đặt lại: cùng ngày chỉ "14:05", khác ngày thêm "dd/MM". */
export function resetText(resetsAtSec: number, now: number, lang: Lang): string {
  const at = resetsAtSec * 1000, d = new Date(at), n = new Date(now);
  const same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return same ? clock(at, lang) : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${clock(at, lang)}`;
}

export function describeInsight(i: SessionInsight, c: InsightDescribeCtx): InsightView {
  const { te, lang, now } = c;
  let title = "";
  const hints: string[] = [];
  let tone: InsightView["tone"] = "warn";
  switch (i.kind) {
    case "context-high":
      title = te("insCtx", { pct: Math.round(i.value ?? 0) });
      hints.push(te("insCtxHint"));
      if ((i.value ?? 0) >= 95) tone = "crit";
      break;
    case "usage-high":
    case "usage-fast": {
      const u = usageWindowOf(i.detail, c.usage);
      const win = u ? windowLabel(u.minutes) : "";
      if (i.kind === "usage-high") {
        title = te("insUsageHigh", { win, pct: Math.round(i.value ?? 0) });
        if ((i.value ?? 0) >= 95) tone = "crit";
      } else {
        title = te("insUsageFast", { win, min: minText(i.value ?? 0, lang) });
        if (u?.w) hints.push(te("insUsageNow", { pct: Math.round(u.w.used) }));
      }
      if (u?.w?.resetsAt) hints.push(te("insReset", { time: resetText(u.w.resetsAt, now, lang) }));
      break;
    }
    case "repeat-fail":
      title = i.detail ? te("insRepeat", { n: Math.round(i.value ?? 0), what: i.detail }) : te("insRepeatNoWhat", { n: Math.round(i.value ?? 0) });
      break;
    case "long-run":
      if (i.detail) { title = te("insLongTool", { min: Math.round(i.value ?? 0), what: i.detail }); hints.push(te("insLongToolHint")); }
      else title = te("insLong", { min: Math.round(i.value ?? 0) });
      break;
  }
  const key = i.source === "statusline" ? "insSrcStatusline" : i.source === "transcript" ? "insSrcTranscript" : i.source === "hook" ? "insSrcHook" : null;
  const age = ageText(now - i.ts, lang);
  const source = key ? `${te(key, { time: clock(i.ts, lang) })}${age ? ` ${te("insAge", { age })}` : ""}` : "";
  return { id: i.id, kind: i.kind, sessionId: i.sessionId, sessionName: c.nameOf(i.sessionId), tone, title, hint: hints.join(" "), source };
}
