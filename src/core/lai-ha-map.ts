/**
 * Home Assistant WebSocket API (chính thức): lõi thuần cho connector `ha`. CHỈ ĐỌC trạng thái.
 * Không bao giờ dựng thông điệp gọi dịch vụ: các lệnh duy nhất được phép là auth, get_states, subscribe_events (xem HA_ALLOWED_TYPES).
 * Tên thân thiện/trạng thái là dữ liệu nhà → mọi activity đều `privacy: "private"`.
 */
import { LA_LIMITS, type LiveActivityInput } from "./m9-types";

export const HA_ALLOWED_TYPES = ["auth", "get_states", "subscribe_events"] as const;
export const HA_MAX_ENTITIES = 32;
/** Khớp giới hạn mảnh cài đặt `la` (strList ≤ 120 ký tự mỗi dòng). */
export const HA_ENTITY_MAX_LEN = 120;
export const HA_LIST_ID = "ha:entities";
/** Một plugin tối đa maxPerPlugin activity: 1 danh sách + tối đa (maxPerPlugin − 1) cảnh báo. */
export const HA_MAX_ALERTS = LA_LIMITS.maxPerPlugin - 1;
export const HA_EXPIRES_IN_SEC = LA_LIMITS.maxExpiresInSec;

/** `domain.object_id` chữ thường (dạng entity_id của Home Assistant). */
export const HA_ENTITY_RE = /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/;
export const isEntityId = (s: unknown): s is string => typeof s === "string" && s.length <= HA_ENTITY_MAX_LEN && HA_ENTITY_RE.test(s);

/** Văn bản ô nhập (mỗi dòng một entity_id; chấp nhận thêm dấu phẩy/chấm phẩy) → danh sách hợp lệ không trùng, và các mục sai. */
export function parseEntitiesText(text: string): { ids: string[]; invalid: string[]; tooMany: boolean } {
  const ids: string[] = [], invalid: string[] = [];
  for (const part of text.split(/[\r\n,;]+/)) {
    const v = part.trim().toLowerCase();
    if (!v) continue;
    if (!isEntityId(v)) { if (!invalid.includes(part.trim())) invalid.push(part.trim()); continue; }
    if (!ids.includes(v)) ids.push(v);
  }
  const tooMany = ids.length > HA_MAX_ENTITIES;
  return { ids: ids.slice(0, HA_MAX_ENTITIES), invalid, tooMany };
}

/** ws:// hoặc wss://, có máy chủ, không nhúng tài khoản/mật khẩu. */
export function haUrlOk(url: unknown): url is string {
  if (typeof url !== "string" || url.length === 0 || url.length > 300) return false;
  try {
    const u = new URL(url);
    return (u.protocol === "ws:" || u.protocol === "wss:") && u.hostname !== "" && u.username === "" && u.password === "";
  } catch { return false; }
}

// ───────────────────────── Trạng thái thực thể ─────────────────────────
export interface HaEntityState { id: string; state: string; name: string; deviceClass?: string; unit?: string }

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Văn bản thuần: bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài. */
export function plain(s: unknown, max: number): string {
  const t = (typeof s === "string" ? s : "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, Math.max(0, max - 1))}…` : t;
}

/** Một phần tử `get_states` hoặc `new_state` của `state_changed`. */
export function parseHaState(raw: unknown): HaEntityState | null {
  const r = rec(raw);
  if (!isEntityId(r.entity_id) || typeof r.state !== "string") return null;
  const a = rec(r.attributes);
  const name = plain(a.friendly_name, LA_LIMITS.itemMax) || r.entity_id;
  const out: HaEntityState = { id: r.entity_id, state: plain(r.state, 60) || "unknown", name };
  const dc = typeof a.device_class === "string" ? a.device_class.toLowerCase() : "";
  if (dc && /^[a-z_]{1,32}$/.test(dc)) out.deviceClass = dc;
  const unit = plain(a.unit_of_measurement, 12);
  if (unit) out.unit = unit;
  return out;
}

// ───────────────────────── Thông điệp ─────────────────────────
export type HaInbound =
  | { kind: "auth_required" } | { kind: "auth_ok" } | { kind: "auth_invalid" }
  | { kind: "result"; id: number; success: boolean; result: unknown }
  | { kind: "state_changed"; id: number; entityId: string; newState: unknown }
  | { kind: "ignored" };

export function parseHaMessage(raw: unknown): HaInbound | null {
  if (typeof raw !== "string" || raw.length > 8_000_000) return null; // get_states của cả nhà có thể lớn
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  const r = rec(m);
  switch (r.type) {
    case "auth_required": return { kind: "auth_required" };
    case "auth_ok": return { kind: "auth_ok" };
    case "auth_invalid": return { kind: "auth_invalid" };
    case "result": return typeof r.id === "number" ? { kind: "result", id: r.id, success: r.success === true, result: r.result } : null;
    case "event": {
      const e = rec(r.event), d = rec(e.data);
      if (e.event_type !== "state_changed" || typeof r.id !== "number" || typeof d.entity_id !== "string") return { kind: "ignored" };
      return { kind: "state_changed", id: r.id, entityId: d.entity_id, newState: d.new_state };
    }
    default: return { kind: "ignored" };
  }
}

export const buildHaAuth = (token: string): string => JSON.stringify({ type: "auth", access_token: token });
export const buildHaGetStates = (id: number): string => JSON.stringify({ id, type: "get_states" });
export const buildHaSubscribe = (id: number): string => JSON.stringify({ id, type: "subscribe_events", event_type: "state_changed" });

// ───────────────────────── Ánh xạ sang activity ─────────────────────────
/** Danh sách "tên = trạng thái" (≤ 8 dòng, theo thứ tự người dùng nhập). Thực thể chưa thấy trong HA → "không tìm thấy". */
export function haListActivity(order: readonly string[], states: ReadonlyMap<string, HaEntityState>): LiveActivityInput {
  const shown = order.slice(0, LA_LIMITS.maxListItems);
  const items = shown.map((id) => {
    const s = states.get(id);
    return s ? { label: plain(s.name, LA_LIMITS.itemMax), value: plain(s.unit && s.state !== "unavailable" && s.state !== "unknown" ? `${s.state} ${s.unit}` : s.state, LA_LIMITS.itemMax) }
             : { label: plain(id, LA_LIMITS.itemMax), value: "không tìm thấy" };
  });
  const hidden = order.length - shown.length;
  return {
    id: HA_LIST_ID, kind: "list", title: "Home Assistant",
    subtitle: hidden > 0 ? `${order.length} thiết bị, ${hidden} chưa hiện` : `${order.length} thiết bị`,
    items, tone: "info", privacy: "private", expiresIn: HA_EXPIRES_IN_SEC,
  };
}

const ALERT_CLASSES: Record<string, string> = { smoke: "Phát hiện khói", gas: "Phát hiện khí gas", moisture: "Phát hiện rò nước", safety: "Cảnh báo an toàn" };

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
/** `ha:alert:<entity_id>`; nếu quá idMax thì dùng băm ngắn (vẫn ổn định theo thực thể). */
export function haAlertId(entityId: string): string {
  const id = `ha:alert:${entityId}`;
  return id.length <= LA_LIMITS.idMax ? id : `ha:alert:${fnv(entityId)}`;
}

/** Cảnh báo cho MỘT thực thể, hoặc null. alarm_control_panel = triggered; binary_sensor smoke/gas/moisture/safety = on. */
export function haAlertActivity(s: HaEntityState): LiveActivityInput | null {
  let title: string | undefined;
  if (s.id.startsWith("alarm_control_panel.") && s.state === "triggered") title = "Báo động đang kích hoạt";
  else if (s.id.startsWith("binary_sensor.") && s.state === "on" && s.deviceClass && ALERT_CLASSES[s.deviceClass]) title = ALERT_CLASSES[s.deviceClass];
  if (!title) return null;
  return { id: haAlertId(s.id), kind: "alert", title, subtitle: plain(s.name, LA_LIMITS.subtitleMax), tone: "danger", priority: "high", privacy: "private", expiresIn: HA_EXPIRES_IN_SEC };
}

/** Các cảnh báo đang bật (theo thứ tự người dùng nhập, tối đa HA_MAX_ALERTS vì hạn mức activity của plugin). */
export function haAlerts(order: readonly string[], states: ReadonlyMap<string, HaEntityState>): Map<string, LiveActivityInput> {
  const out = new Map<string, LiveActivityInput>();
  for (const id of order) {
    if (out.size >= HA_MAX_ALERTS) break;
    const s = states.get(id), a = s && haAlertActivity(s);
    if (a) out.set(a.id, a);
  }
  return out;
}
