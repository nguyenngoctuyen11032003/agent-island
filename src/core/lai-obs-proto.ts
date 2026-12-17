/**
 * obs-websocket v5 (giao thức chính thức, obsproject/obs-websocket docs/generated/protocol.md): lõi thuần.
 * Không import electron/node: hàm băm SHA-256→base64 được truyền vào (main dùng node:crypto).
 * Chỉ ĐỌC trạng thái ghi hình/phát trực tiếp; không bao giờ gửi yêu cầu điều khiển (không Start/Stop...).
 */
import type { LiveActivityInput } from "./m9-types";

export const OBS_RPC_VERSION = 1;
/** EventSubscription::Outputs = (1 << 6). Chỉ đăng ký nhóm sự kiện này (không nhận âm lượng, cảnh... ). */
export const OBS_SUB_OUTPUTS = 1 << 6;
/** WebSocketCloseCode::AuthenticationFailed. */
export const OBS_CLOSE_AUTH_FAILED = 4009;
export const OBS_OP = { Hello: 0, Identify: 1, Identified: 2, Reidentify: 3, Event: 5, Request: 6, RequestResponse: 7 } as const;
/** Yêu cầu duy nhất connector được phép gửi (cùng Identify). */
export const OBS_ALLOWED_REQUESTS = ["GetRecordStatus", "GetStreamStatus"] as const;
export type ObsRequestType = (typeof OBS_ALLOWED_REQUESTS)[number];
export type ObsOutputKind = "record" | "stream";
export const OBS_REQUEST_OF: Record<ObsOutputKind, ObsRequestType> = { record: "GetRecordStatus", stream: "GetStreamStatus" };

/** Hàm băm: base64(sha256(utf8(chuỗi))). */
export type Sha256B64 = (input: string) => string;

/** authentication = base64(sha256( base64(sha256(password + salt)) + challenge )). */
export function obsAuthString(password: string, salt: string, challenge: string, sha256b64: Sha256B64): string {
  return sha256b64(sha256b64(password + salt) + challenge);
}

const HOST_RE = /^[A-Za-z0-9.-]{1,253}$/;
export function obsHostOk(host: unknown): host is string { return typeof host === "string" && HOST_RE.test(host); }
export function obsPortOk(port: unknown): port is number { return typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535; }
/** `ws://<host>:<port>`; null nếu host/cổng không hợp lệ. */
export function obsUrl(host: unknown, port: unknown): string | null {
  return obsHostOk(host) && obsPortOk(port) ? `ws://${host}:${port}` : null;
}

// ───────────────────────── Dựng thông điệp ─────────────────────────
export function buildIdentify(authentication?: string): string {
  return JSON.stringify({ op: OBS_OP.Identify, d: { rpcVersion: OBS_RPC_VERSION, eventSubscriptions: OBS_SUB_OUTPUTS, ...(authentication ? { authentication } : {}) } });
}
export function buildRequest(type: ObsRequestType, requestId: string): string {
  return JSON.stringify({ op: OBS_OP.Request, d: { requestType: type, requestId } });
}

// ───────────────────────── Đọc thông điệp ─────────────────────────
export interface ObsStatusData { active: boolean; paused: boolean; reconnecting: boolean; durationMs: number }
export type ObsInbound =
  | { kind: "hello"; auth?: { challenge: string; salt: string } }
  | { kind: "identified" }
  | { kind: "event"; output: ObsOutputKind; active: boolean; state: string }
  | { kind: "response"; requestType: string; requestId: string; ok: boolean; code: number; data?: ObsStatusData }
  | { kind: "ignored" };

const MAX_MSG = 65_536;
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Đọc một khung văn bản; trả null nếu không phải JSON/không đúng dạng {op,d}. Sự kiện không quan tâm → `ignored`. */
export function parseObsMessage(raw: unknown): ObsInbound | null {
  if (typeof raw !== "string" || raw.length > MAX_MSG) return null;
  let msg: unknown;
  try { msg = JSON.parse(raw); } catch { return null; }
  const m = rec(msg);
  if (typeof m.op !== "number") return null;
  const d = rec(m.d);
  switch (m.op) {
    case OBS_OP.Hello: {
      const a = rec(d.authentication), challenge = str(a.challenge), salt = str(a.salt);
      return challenge !== undefined && salt !== undefined ? { kind: "hello", auth: { challenge, salt } } : { kind: "hello" };
    }
    case OBS_OP.Identified: return { kind: "identified" };
    case OBS_OP.Event: {
      const type = str(d.eventType), data = rec(d.eventData);
      if (type !== "RecordStateChanged" && type !== "StreamStateChanged") return { kind: "ignored" };
      return { kind: "event", output: type === "RecordStateChanged" ? "record" : "stream", active: data.outputActive === true, state: str(data.outputState) ?? "" };
    }
    case OBS_OP.RequestResponse: {
      const st = rec(d.requestStatus), type = str(d.requestType), id = str(d.requestId);
      if (!type || !id) return null;
      const rd = rec(d.responseData);
      const out: ObsInbound = { kind: "response", requestType: type, requestId: id, ok: st.result === true, code: typeof st.code === "number" ? st.code : 0 };
      if (out.ok) {
        const dur = typeof rd.outputDuration === "number" && Number.isFinite(rd.outputDuration) ? Math.max(0, rd.outputDuration) : timecodeMs(str(rd.outputTimecode));
        out.data = { active: rd.outputActive === true, paused: rd.outputPaused === true, reconnecting: rd.outputReconnecting === true, durationMs: dur };
      }
      return out;
    }
    default: return { kind: "ignored" };
  }
}

/** "00:12:34.567" → ms (dự phòng khi thiếu outputDuration). Sai dạng → 0. */
export function timecodeMs(tc: string | undefined): number {
  const m = /^(\d{1,3}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(tc ?? "");
  if (!m) return 0;
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + (m[4] ? Number(m[4].padEnd(3, "0")) : 0);
}

// ───────────────────────── Trạng thái đầu ra ─────────────────────────
export interface ObsOutputState { active: boolean; paused: boolean; reconnecting: boolean; durationMs: number }
export const OBS_OFF: ObsOutputState = { active: false, paused: false, reconnecting: false, durationMs: 0 };

/** Áp sự kiện `RecordStateChanged`/`StreamStateChanged` (outputActive + outputState) lên trạng thái trước đó. */
export function applyObsEvent(prev: ObsOutputState, ev: { active: boolean; state: string }): ObsOutputState {
  const s = ev.state;
  const active = ev.active || s.endsWith("_PAUSED") || s.endsWith("_RESUMED") || s.endsWith("_RECONNECTING") || s.endsWith("_RECONNECTED");
  if (!active) return OBS_OFF;
  const paused = s.endsWith("_PAUSED") ? true : s.endsWith("_RESUMED") ? false : prev.active ? prev.paused : false;
  const reconnecting = s.endsWith("_RECONNECTING") ? true : s.endsWith("_RECONNECTED") ? false : prev.active ? prev.reconnecting : false;
  return { active: true, paused, reconnecting, durationMs: prev.active ? prev.durationMs : 0 };
}
export function applyObsStatus(d: ObsStatusData): ObsOutputState { return d.active ? { ...d } : OBS_OFF; }

/** 00:12:34 (giờ không giới hạn 2 chữ số). */
export function fmtHms(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 3600))}:${p(Math.floor((total % 3600) / 60))}:${p(total % 60)}`;
}

/** Thời sống ngắn của activity OBS: connector LÀM MỚI mỗi tick; connector chết thì activity tự biến mất. */
export const OBS_EXPIRES_IN_SEC = 30;
/** Chu kỳ làm mới (CHỈ chạy khi đang ghi/phát). */
export const OBS_TICK_MS = 5_000;
export const OBS_IDS = { record: "obs:record", stream: "obs:stream" } as const;

/** Activity hiển thị cho một đầu ra; null khi không hoạt động (→ gỡ activity). */
export function obsActivity(kind: ObsOutputKind, st: ObsOutputState): LiveActivityInput | null {
  if (!st.active) return null;
  let title: string, tone: "danger" | "wait" | "warn";
  if (kind === "record") { title = st.paused ? "Tạm dừng ghi hình" : "Đang ghi hình"; tone = st.paused ? "wait" : "danger"; }
  else { title = st.reconnecting ? "Đang kết nối lại luồng" : "Đang phát trực tiếp"; tone = st.reconnecting ? "warn" : "danger"; }
  return { id: OBS_IDS[kind], kind: "status", title, subtitle: fmtHms(st.durationMs), tone, expiresIn: OBS_EXPIRES_IN_SEC };
}
