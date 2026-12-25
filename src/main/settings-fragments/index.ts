import assistant from "./assistant";
import calendar from "./calendar";
import codex from "./codex";
import controls from "./controls";
import cu from "./cu";
import agents from "./agents";
import clip from "./clip";
import ent from "./ent";
import focus from "./focus";
import lnc from "./lnc";
import notes from "./notes";
import orbchat from "./orbchat";
import quick from "./quick";
import shelf from "./shelf";
import symbi from "./symbi";
import tasks from "./tasks";
import inbox from "./inbox";
import media from "./media";
import notifications from "./notifications";
import peeks from "./peeks";
import pairing from "./pairing";
import priv from "./priv";
import profiles from "./profiles";
import smart from "./smart";
import sound from "./sound";
import startup from "./startup";
import type { SettingsFragment } from "./types";
import { record } from "./validate";
import ui from "./ui";
import updates from "./updates";
import work from "./work";

/** Danh sách mảnh cài đặt. File CHUNG: chỉ Phase 0 / người tích hợp sửa. */
export const FRAGMENTS: readonly SettingsFragment<object>[] = [assistant, codex, calendar, controls, peeks, notifications, media, updates, inbox, profiles, ent, agents, ui, pairing, lnc, focus, tasks, notes, clip, shelf, quick, priv, smart, startup, cu, work, orbchat, sound, symbi];

export type FeatureSettings = Record<string, object>;

/** Luôn trả về bản sao: không ai giữ tham chiếu tới defaults của mảnh (stub validate trả thẳng fallback). */
function safe<T extends object>(f: SettingsFragment<T>, raw: unknown, fallback: T): T {
  try { const v = f.validate(raw, fallback); return structuredClone(v && typeof v === "object" ? v : fallback); }
  catch { return structuredClone(fallback); }
}

/**
 * Nạp từ config.json (dữ liệu cũ/hỏng → defaults). Namespace mà bản này KHÔNG đăng ký (của nhánh khác hoặc bản mới hơn
 * dùng chung ~/.agent-island) được giữ nguyên nếu là object, để lần lưu sau không xóa mất cài đặt của người khác.
 */
export function loadFeatures(raw: unknown, frags: readonly SettingsFragment<object>[] = FRAGMENTS): FeatureSettings {
  const r = record(raw);
  const known = new Set(frags.map((f) => f.ns));
  const unknown = Object.entries(r).filter(([ns, v]) => !known.has(ns) && v && typeof v === "object" && !Array.isArray(v));
  return { ...(Object.fromEntries(unknown) as FeatureSettings), ...Object.fromEntries(frags.map((f) => [f.ns, safe(f, r[f.ns] === undefined ? f.defaults : r[f.ns], f.defaults)])) };
}

/** Áp bản vá từ renderer: chỉ ns đã đăng ký, vá từng trường rồi validate với giá trị đang dùng làm dự phòng. */
export function mergeFeatures(prev: FeatureSettings, patch: unknown, frags: readonly SettingsFragment<object>[] = FRAGMENTS): FeatureSettings {
  const p = record(patch);
  const next: FeatureSettings = { ...prev };
  for (const f of frags) {
    if (!(f.ns in p)) continue;
    const cur = prev[f.ns] ?? f.defaults;
    next[f.ns] = safe(f, { ...cur, ...record(p[f.ns]) }, cur);
  }
  return next;
}

export function fragmentOf<T extends object>(s: { features: FeatureSettings }, f: SettingsFragment<T>): T {
  return (s.features?.[f.ns] as T | undefined) ?? f.defaults;
}
