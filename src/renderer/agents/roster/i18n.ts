// Chuỗi của roster (vi + en). Đọc thẳng từ dict nên chạy được ngoài React và trước khi người tích hợp đăng ký namespace vào i18n.ts.
import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";

export const DICT = {
  vi: {
    needsYou: "Cần bạn", running: "Đang chạy", preparing: "Đang chuẩn bị", done: "Đã xong", failed: "Thất bại", silent: "Im lặng", idle: "Rảnh",
    reason_permission: "Xin quyền", reason_question: "Câu hỏi", reason_plan: "Duyệt kế hoạch", reason_input: "Cần bổ sung thông tin", reason_error: "Lỗi", reason_reply: "AI đang hỏi bạn",
    ariaSessions: "{n} phiên agent",
    ariaNone: "Không có agent nào đang chạy",
    ariaActive: "{n} agent đang hoạt động",
    ariaSubs: "gồm {n} subagent",
    ariaNeeds: "{n} cần bạn",
    ariaRunning: "{n} đang chạy",
    ariaPreparing: "{n} đang chuẩn bị",
    ariaFailed: "{n} thất bại",
    ariaDone: "{n} đã xong",
    ariaIdle: "{n} chưa giao việc",
    ariaSilent: "{n} im lặng",
    annNew: "{name} cần bạn: {reason}",
    annNewMany: "{n} agent mới cần bạn: {detail}",
    annSummary: "{n} agent đang hoạt động, {needs} cần bạn",
    annClear: "Không còn agent nào cần bạn",
    panelTitle: "Agent đang chạy", sectionNeeds: "Cần bạn", sectionSessions: "Phiên",
    emptyTitle: "Không có agent nào đang chạy", 
    waited: "chờ {t}", sinceRun: "từ {t}", review: "Duyệt", openSession: "Mở phiên",
    mainAgent: "Agent chính", awaitingChildren: "đang đợi subagent", awaitingBg: "đang đợi việc nền: {desc}", awaitingBgBare: "đang đợi việc nền", subagentCount: "{n} subagent",
    moreDone: "+{n} đã xong trước đó", silentHint: "không có tín hiệu {t}", inferred: "dựng lại từ sự kiện còn thiếu",
    unitMain: "{name} (agent chính)", unitSub: "{name} (subagent của {session})", needsListLabel: "Danh sách agent cần bạn",
    sessionListLabel: "Agent của phiên {name}", summaryLine: "{active} đang hoạt động · {needs} cần bạn · {done} xong",
  },
  en: {
    needsYou: "Needs you", running: "Running", preparing: "Preparing", done: "Done", failed: "Failed", silent: "Quiet", idle: "Idle",
    reason_permission: "Permission", reason_question: "Question", reason_plan: "Plan review", reason_input: "Needs more info", reason_error: "Error", reason_reply: "Agent is asking you",
    ariaSessions: "{n} agent sessions",
    ariaNone: "No agents running",
    ariaActive: "{n} agents active",
    ariaSubs: "including {n} subagents",
    ariaNeeds: "{n} need you",
    ariaRunning: "{n} running",
    ariaPreparing: "{n} preparing",
    ariaFailed: "{n} failed",
    ariaDone: "{n} done",
    ariaIdle: "{n} with no task yet",
    ariaSilent: "{n} quiet",
    annNew: "{name} needs you: {reason}",
    annNewMany: "{n} more agents need you: {detail}",
    annSummary: "{n} agents active, {needs} need you",
    annClear: "No agent needs you now",
    panelTitle: "Running agents", sectionNeeds: "Needs you", sectionSessions: "Sessions",
    emptyTitle: "No agents running", 
    waited: "waiting {t}", sinceRun: "for {t}", review: "Review", openSession: "Open session",
    mainAgent: "Main agent", awaitingChildren: "waiting for subagents", awaitingBg: "waiting for background work: {desc}", awaitingBgBare: "waiting for background work", subagentCount: "{n} subagents",
    moreDone: "+{n} finished earlier", silentHint: "no signal for {t}", inferred: "rebuilt from missing events",
    unitMain: "{name} (main agent)", unitSub: "{name} (subagent of {session})", needsListLabel: "Agents that need you",
    sessionListLabel: "Agents of session {name}", summaryLine: "{active} active · {needs} need you · {done} done",
  },
} as const;

export type RosterKey = keyof typeof DICT.vi;
export type Vars = Record<string, string | number>;
export type Rt = (k: RosterKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeRt(lang: Lang): Rt {
  return (k, vars) => fmt((DICT[lang] as Record<string, string>)[k] ?? (DICT.vi as Record<string, string>)[k] ?? k, vars);
}
export function useRt(): { lang: Lang; rt: Rt } {
  const lang = useContext(LangContext);
  const rt = useMemo(() => makeRt(lang), [lang]);
  return { lang, rt };
}
