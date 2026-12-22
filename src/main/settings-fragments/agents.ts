import {
  AGENT_IDS, DEFAULT_AGENTS_SETTINGS, RULE_EXPIRIES,
  type AgentId, type AgentsSettings, type RuleScopeKind,
} from "../../core/agent-types";
import { defineFragment } from "./types";
import { isValidAccelerator } from "../../core/hotkey";
import { bool, int, oneOf, record, strList } from "./validate";

/** Cài đặt "agents" (M6): quy tắc Luôn cho phép, danh sách an toàn, nhật ký, cảnh báo phiên, từ xa, adapter. Renderer đọc settings.features.agents. */
export type AgentsFragment = AgentsSettings;

const SORT_MODES = ["status", "project", "recent"] as const;
const SCOPES: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];
const SESSION_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim();

function safeCommands(v: unknown, fb: string[]): string[] {
  const out = strList(v, 100, 60, fb).map((x) => clean(x).toLowerCase().replace(/\s+/g, " ")).filter((x) => /^[a-z0-9][a-z0-9 ._-]{0,59}$/.test(x));
  return [...new Set(out)];
}
function aliases(v: unknown, fb: Record<string, string>): Record<string, string> {
  if (v === undefined) return fb;
  const out: Record<string, string> = {};
  let n = 0;
  for (const [k, x] of Object.entries(record(v))) {
    if (!SESSION_ID.test(k) || typeof x !== "string") continue;
    const name = clean(x).slice(0, 60);
    if (name && n++ < 200) out[k] = name;
  }
  return out;
}
function pinned(v: unknown, fb: string[]): string[] {
  if (!Array.isArray(v)) return fb;
  return [...new Set(v.filter((x): x is string => typeof x === "string" && SESSION_ID.test(x)))].slice(0, 100);
}

const agents = defineFragment<AgentsFragment>({
  ns: "agents",
  defaults: structuredClone(DEFAULT_AGENTS_SETTINGS),
  validate: (raw, fb) => {
    const r = record(raw);
    const ru = record(r.rules), sl = record(r.safeList), dl = record(r.decisionLog), ins = record(r.insight), an = record(ins.anomaly), se = record(r.sessions), rm = record(r.remote), ad = record(r.adapters), nf = record(r.notify);
    const adapters = { ...fb.adapters } as Record<AgentId, boolean>;
    for (const id of AGENT_IDS) adapters[id] = bool(ad[id], fb.adapters[id]);
    // claude và codex là agent có sẵn: không tắt được bằng cờ này (có công tắc riêng ở module/Cài đặt cũ).
    return {
      rules: { defaultExpiry: oneOf(ru.defaultExpiry, RULE_EXPIRIES, fb.rules.defaultExpiry), defaultScope: oneOf(ru.defaultScope, SCOPES, fb.rules.defaultScope) },
      safeList: { enabled: bool(sl.enabled, fb.safeList.enabled), commands: safeCommands(sl.commands, fb.safeList.commands) },
      decisionLog: { enabled: bool(dl.enabled, fb.decisionLog.enabled), keepDays: int(dl.keepDays, 1, 365, fb.decisionLog.keepDays) },
      insight: {
        completionSummary: bool(ins.completionSummary, fb.insight.completionSummary),
        contextWarnPct: int(ins.contextWarnPct, 50, 99, fb.insight.contextWarnPct),
        usageWarn: bool(ins.usageWarn, fb.insight.usageWarn),
        anomaly: {
          enabled: bool(an.enabled, fb.insight.anomaly.enabled),
          repeatFail: int(an.repeatFail, 2, 20, fb.insight.anomaly.repeatFail),
          longRunMin: int(an.longRunMin, 2, 240, fb.insight.anomaly.longRunMin),
        },
      },
      sessions: {
        pinned: pinned(se.pinned, fb.sessions.pinned),
        aliases: aliases(se.aliases, fb.sessions.aliases),
        groupByProject: bool(se.groupByProject, fb.sessions.groupByProject),
        hideOlderHours: int(se.hideOlderHours, 0, 24 * 30, fb.sessions.hideOlderHours),
        onlyNeedsMe: bool(se.onlyNeedsMe, fb.sessions.onlyNeedsMe),
        sortMode: oneOf(se.sortMode, SORT_MODES, fb.sessions.sortMode),
        nextNeedsHotkey: typeof se.nextNeedsHotkey === "string" && isValidAccelerator(se.nextNeedsHotkey.trim()) ? se.nextNeedsHotkey.trim() : fb.sessions.nextNeedsHotkey,
      },
      remote: { enabled: bool(rm.enabled, fb.remote.enabled), wslMode: oneOf(rm.wslMode, ["auto", "mirrored", "nat"] as const, fb.remote.wslMode) },
      adapters,
      notify: { onDone: bool(nf.onDone, fb.notify.onDone) },
    };
  },
  dataNotice: {
    vi: "Theo dõi agent AI: island đọc sự kiện hook của các công cụ bạn đã cài (tên công cụ, lệnh đã che bí mật, trạng thái) và giữ nhật ký quyết định duyệt quyền trên máy này (mặc định 30 ngày, xuất/xóa được). Quy tắc \"Luôn cho phép\" do island quản lý, có phạm vi và hạn dùng, không bao giờ áp cho lệnh nguy hiểm. Môi trường từ xa (WSL/SSH/container) mặc định tắt, mỗi môi trường một token riêng. Không gửi gì ra ngoài.",
    en: "AI agent monitoring: the island reads hook events from the tools you installed (tool name, redacted command, status) and keeps a local decision log of permission answers (30 days by default, exportable and clearable). \"Always allow\" rules are managed by the island, scoped and expiring, and never apply to dangerous commands. Remote environments (WSL/SSH/container) are off by default, one token each. Nothing is sent anywhere.",
  },
});
export default agents;
