// Mô hình hiển thị THUẦN của Cài đặt › Agent (không React): dữ liệu từ IPC → chữ/nhãn/hành động. Test không cần dựng giao diện.
import type { AdapterActionResult, AdapterStatusEx } from "../../adapters/adapter-ui-types";
import { AGENT_IDS, isAgentId, type AdapterLevel, type AgentId } from "../../core/agent-types";
import type { Lang } from "../i18n";
import { makeTa, taMaybe, type AdpKey, type Ta } from "./i18n";

const LEVELS: readonly AdapterLevel[] = ["hooks", "process", "none"];
const bool = (v: unknown): boolean => v === true;
const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v ? v.slice(0, max) : undefined);

/** Làm sạch dữ liệu IPC (không tin kiểu): bỏ mục sai, đủ thứ tự AGENT_IDS, mục trùng lấy mục đầu. Không phải mảng → null (lỗi). */
export function sanitizeStatuses(x: unknown): AdapterStatusEx[] | null {
  if (!Array.isArray(x)) return null;
  const byId = new Map<AgentId, AdapterStatusEx>();
  for (const raw of x) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!isAgentId(r.id) || byId.has(r.id)) continue;
    const c = (r.caps && typeof r.caps === "object" ? r.caps : {}) as Record<string, unknown>;
    const level = LEVELS.includes(c.level as AdapterLevel) ? (c.level as AdapterLevel) : "none";
    const hs = r.hookState && typeof r.hookState === "object" ? (r.hookState as Record<string, unknown>) : null;
    const docs = text(r.docsUrl, 300);
    byId.set(r.id, {
      id: r.id,
      name: text(r.name, 60) ?? r.id,
      caps: { level, permissions: bool(c.permissions), usage: bool(c.usage), install: bool(c.install), ...(text(c.limitation, 60) ? { limitation: text(c.limitation, 60) } : {}) },
      found: r.found === true ? true : r.found === false ? false : null,
      version: text(r.version, 40) ?? null,
      hooksInstalled: bool(r.hooksInstalled),
      // Chỉ nhận liên kết https (chặn javascript:, file:, …).
      ...(docs && /^https:\/\/[^\s]+$/i.test(docs) ? { docsUrl: docs } : {}),
      ...(text(r.error, 300) ? { error: text(r.error, 300) } : {}),
      ...(hs ? { hookState: { permissions: bool(hs.permissions), ...(hs.outdated === true ? { outdated: true } : {}) } } : {}),
    });
  }
  return AGENT_IDS.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
}

export const levelKey = (l: AdapterLevel): AdpKey => (l === "hooks" ? "levelHooks" : l === "process" ? "levelProcess" : "levelNone");

export function foundText(s: AdapterStatusEx, t: Ta): string {
  if (s.found === true) return s.version ? t("foundVersion", { version: s.version }) : t("found");
  if (s.found === false) return t("notFound");
  return t("unknownFound");
}

export type Tone = "ok" | "warn" | "muted";
export interface HookView { text: string; tone: Tone; outdated: boolean }

/** Trạng thái hook. null = agent này không dùng hook cài được (chỉ theo dõi tiến trình): giao diện hiện lời hạn chế thay vì dòng "Hook". */
export function hookView(s: AdapterStatusEx, t: Ta): HookView | null {
  if (!s.caps.install) return null;
  const outdated = s.hookState?.outdated === true;
  if (s.hooksInstalled && outdated) return { text: t("hookOutdated"), tone: "warn", outdated: true };
  if (s.hooksInstalled) return { text: s.hookState?.permissions ? t("hookOnPerm") : t("hookOn"), tone: "ok", outdated: false };
  if (outdated) return { text: t("hookOutdated"), tone: "warn", outdated: true };
  return { text: t("hookOff"), tone: "muted", outdated: false };
}

export type ActionKind = "install" | "reinstall";
/** Nút chính: Cài (chưa cài), Cài lại (đường dẫn đổi). Đã cài và còn mới → không có nút cài (chỉ còn Gỡ). */
export function primaryAction(s: AdapterStatusEx): ActionKind | null {
  if (!s.caps.install) return null;
  if (!s.hooksInstalled) return s.hookState?.outdated ? "reinstall" : "install";
  return s.hookState?.outdated ? "reinstall" : null;
}
export const canUninstall = (s: AdapterStatusEx): boolean => s.caps.install && (s.hooksInstalled || s.hookState?.outdated === true);

/** Lời hạn chế bằng chữ thường; khóa lạ → null (không hiện khóa trần). */
export function limitationText(lang: Lang, s: AdapterStatusEx): string | null {
  return s.caps.limitation ? taMaybe(lang, s.caps.limitation) : null;
}

export interface ResultView { kind: "ok" | "warn" | "error"; lines: string[] }

/** Kết quả cài/gỡ → các dòng thông báo. Lỗi từ main đã bằng tiếng Việt và đã che đường dẫn; mã ngắn ("unsupported") được dịch. */
export function resultView(r: AdapterActionResult | null | undefined, what: "install" | "uninstall", name: string, t: Ta): ResultView {
  if (!r || typeof r !== "object") return { kind: "error", lines: [t("failed", { why: t("errGeneric") })] };
  if (!r.ok) {
    const why = r.error === "unsupported" ? t("errUnsupported") : r.error === "invalid-agent" ? t("errInvalid") : r.error ? String(r.error).slice(0, 400) : t("errGeneric");
    return { kind: "error", lines: [t("failed", { why })] };
  }
  const lines = [r.changed ? t(what === "install" ? "okInstalled" : "okUninstalled", { name }) : t("okNoChange", { name })];
  if (r.backup) lines.push(t("backupAt", { path: String(r.backup).slice(0, 300) }));
  if (r.changed && what === "install") lines.push(t("restartHint", { name }));
  if (r.warning) return { kind: "warn", lines: [...lines, String(r.warning).slice(0, 300)] };
  return { kind: "ok", lines };
}

export { makeTa };
