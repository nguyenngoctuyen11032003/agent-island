// Mô hình thuần của giao diện Live Activity (M9, vùng la-ui): không React, không electron, không đồng hồ ngầm.
// Mọi dữ liệu từ main/plugin là CHƯA TIN CẬY: phân tích lại ở đây (kiểu, độ dài, danh sách trắng) trước khi vẽ.
import {
  LA_CONNECTOR_IDS, LA_CONNECTOR_MAX_RESTARTS, LA_KINDS, LA_LIMITS, LA_PERMISSIONS, LA_PRIORITIES, LA_SENSITIVE_PERMISSIONS, LA_TONES,
  type LaActivityView, type LaAction, type LaConnectorId, type LaConnectorStatus, type LaConnectorView, type LaIcon, type LaItemInput, type LaKind,
  type LaPermission, type LaPluginState, type LaPluginView, type LaPriority, type LaStatus, type LaTone,
} from "../../core/m9-types";

// ───────────────────────── Phân tích dữ liệu nhận được ─────────────────────────
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined);

/** Số activity tối đa renderer chịu vẽ (phòng main gửi quá nhiều). */
export const MAX_SHOWN = 50;

/** Tên icon có trong icons.tsx của island (test kiểm khớp với file thật). Tên lạ → icon mặc định theo loại. */
export const KNOWN_ICONS: ReadonlySet<string> = new Set([
  "agent", "check", "music", "mic", "camera", "warn", "focus", "coffee", "timer", "bell", "play", "pause", "next", "prev", "system", "chat", "tools", "note", "live",
  "shelf", "clip", "phone", "gear", "sliders", "pin", "send", "battery", "moon", "sparkle", "stop", "x", "trash", "back", "tick", "calendar", "speaker", "download", "shield", "grid",
  "chev", "plus", "expand", "shrink", "history", "compose", "folder", "keyboard", "palette", "link", "shuffle", "repeat", "repeat1", "book", "day", "search", "branch",
]);
export const KIND_ICON: Record<LaKind, string> = { progress: "download", timer: "timer", status: "sparkle", list: "grid", alert: "warn" };
/** Tone → icon + khóa chữ (không chỉ dựa vào màu). */
export const TONE_ICON: Record<LaTone, string> = { run: "play", wait: "timer", done: "check", warn: "warn", danger: "stop", info: "bell" };
export const toneOf = (a: { tone?: unknown }): LaTone => oneOf(a.tone, LA_TONES) ?? "info";

function parseIcon(v: unknown): LaIcon | undefined {
  const r = rec(v);
  if (typeof r.name === "string" && r.name) return { name: r.name.slice(0, 64) };
  if (typeof r.svg === "string" && r.svg && byteLength(r.svg) <= LA_LIMITS.svgMaxBytes) return { svg: r.svg };
  return undefined;
}
function parseItems(v: unknown): LaItemInput[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: LaItemInput[] = [];
  for (const x of v.slice(0, LA_LIMITS.maxListItems)) {
    const r = rec(x);
    const label = clip(r.label, LA_LIMITS.itemMax);
    if (!label) continue;
    const value = clip(r.value, LA_LIMITS.itemMax);
    out.push(value ? { label, value } : { label });
  }
  return out;
}
function parseActions(v: unknown): LaAction[] {
  if (!Array.isArray(v)) return [];
  const out: LaAction[] = [];
  for (const x of v.slice(0, LA_LIMITS.maxActions)) {
    const r = rec(x);
    const id = clip(r.id, LA_LIMITS.idMax), label = clip(r.label, LA_LIMITS.labelMax);
    if (id && label) out.push({ id, label });
  }
  return out;
}

/** Một activity nhận từ main/snapshot → dạng đã kẹp; sai cấu trúc → null (bỏ). `privacy` lạ coi là "private" (nghiêng về che). */
export function parseActivity(v: unknown): LaActivityView | null {
  const r = rec(v);
  const id = clip(r.id, LA_LIMITS.idMax);
  const kind = oneOf(r.kind, LA_KINDS);
  if (!id || !kind || typeof r.title !== "string") return null;
  const icon = parseIcon(r.icon);
  const progress = num(r.progress);
  const endsAt = num(r.endsAt);
  const items = parseItems(r.items);
  const subtitle = clip(r.subtitle, LA_LIMITS.subtitleMax);
  const source = clip(r.source, LA_LIMITS.sourceMax);
  return {
    v: 1, id, source, sourceName: clip(r.sourceName, LA_LIMITS.sourceMax) || source, kind,
    title: r.title.slice(0, LA_LIMITS.titleMax),
    ...(subtitle ? { subtitle } : {}),
    ...(icon ? { icon } : {}),
    ...(progress !== undefined ? { progress: clamp01(progress) } : {}),
    ...(endsAt !== undefined ? { endsAt } : {}),
    ...(items ? { items } : {}),
    actions: parseActions(r.actions),
    priority: oneOf(r.priority, LA_PRIORITIES) ?? "normal",
    tone: toneOf(r),
    privacy: r.privacy === "public" ? "public" : "private",
    createdAt: num(r.createdAt) ?? 0, updatedAt: num(r.updatedAt) ?? 0, expiresAt: num(r.expiresAt) ?? 0,
  };
}
/** Nhận `LaTabData` ({activities}) hoặc mảng thẳng (sự kiện `activities`). */
export function parseActivities(v: unknown): LaActivityView[] {
  const raw = Array.isArray(v) ? v : Array.isArray(rec(v).activities) ? (rec(v).activities as unknown[]) : [];
  const out: LaActivityView[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, MAX_SHOWN * 2)) {
    const a = parseActivity(x);
    if (!a) continue;
    const key = `${a.source}\u0000${a.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
    if (out.length >= MAX_SHOWN) break;
  }
  return out;
}

/** Tham chiếu activity gửi về main (dismiss/action): `<nguồn>:<id>`. Id trần có thể trùng giữa hai plugin nên main không biết là cái nào. */
export const activityRef = (a: { source: string; id: string }): string => `${a.source}:${a.id}`;

export const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

// ───────────────────────── Sắp xếp ─────────────────────────
const PRI_RANK: Record<LaPriority, number> = { high: 0, normal: 1, low: 2 };
/** Ưu tiên cao trước; trong cùng mức: cảnh báo (alert) trước, rồi mới cập nhật gần nhất, cuối cùng theo id cho ổn định. Không đổi mảng gốc. */
export function sortActivities(list: readonly LaActivityView[]): LaActivityView[] {
  return [...list].sort((a, b) =>
    PRI_RANK[a.priority] - PRI_RANK[b.priority]
    || Number(b.kind === "alert") - Number(a.kind === "alert")
    || b.updatedAt - a.updatedAt
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ───────────────────────── Che nội dung riêng tư ─────────────────────────
/** Ký tự che trung tính (6 dấu chấm tròn). */
export const MASK = "\u2022".repeat(6);
export interface ViewAction extends LaAction { disabled?: boolean }
export interface LiveCard extends Omit<LaActivityView, "actions"> { actions: ViewAction[]; masked: boolean }

/**
 * Che activity `privacy: "private"` khi đang chia sẻ màn hình: title/subtitle/dòng danh sách thành ký tự che, bỏ icon SVG, nút hành động bị vô hiệu
 * (nhãn che). Activity công khai, hoặc không chia sẻ màn hình, giữ nguyên. Tự viết ở đây, không phụ thuộc bản của la-core.
 */
export function maskActivity(a: LaActivityView, sharing: boolean): LiveCard {
  if (!(sharing && a.privacy === "private")) return { ...a, actions: a.actions.map((x) => ({ ...x })), masked: false };
  const { icon, subtitle, items, ...rest } = a;
  const namedIcon = icon && "name" in icon ? icon : undefined;
  return {
    ...rest,
    title: MASK,
    ...(subtitle ? { subtitle: MASK } : {}),
    ...(namedIcon ? { icon: namedIcon } : {}),
    ...(items ? { items: items.map((i) => ({ label: MASK, ...(i.value ? { value: MASK } : {}) })) } : {}),
    actions: a.actions.map((x) => ({ id: x.id, label: MASK, disabled: true })),
    masked: true,
  };
}
type SharingSource = { profile?: { state?: { overlays?: unknown } }; settings?: { privacy?: unknown } } | null | undefined;
/**
 * Tín hiệu "đang chia sẻ màn hình" của island: lớp phủ hồ sơ `private-share` (main bật khi nhận ra đang chia sẻ/trình chiếu:
 * `profileScreenShare()` dùng đúng nguồn này) HOẶC chế độ riêng tư thủ công (`settings.privacy`).
 */
export function isMaskingContext(snap: SharingSource): boolean {
  const overlays = snap?.profile?.state?.overlays;
  if (Array.isArray(overlays) && overlays.includes("private-share")) return true;
  return snap?.settings?.privacy === true;
}

// ───────────────────────── Đếm ngược / tiến độ ─────────────────────────
export function remainingMs(endsAt: number | undefined, now: number): number | undefined {
  return endsAt === undefined ? undefined : Math.max(0, endsAt - now);
}
/** "m:ss", hoặc "h:mm:ss" từ 1 giờ trở lên. Làm tròn LÊN giây (còn 0,4 s vẫn hiện 0:01) để không nhảy về 0:00 sớm. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
/** 0..100 (số nguyên) hoặc undefined khi không xác định. */
export function percentOf(progress: number | undefined | null): number | undefined {
  return typeof progress === "number" && Number.isFinite(progress) ? Math.round(clamp01(progress) * 100) : undefined;
}
/** Cần đồng hồ 1 giây? Chỉ khi có activity còn đếm ngược chưa tới mốc. Không có → không timer nào chạy. */
export function needsTick(list: readonly { kind: LaKind; endsAt?: number }[], now: number): boolean {
  return list.some((a) => (a.kind === "timer" || a.kind === "progress") && a.endsAt !== undefined && a.endsAt > now);
}

/** Đồng hồ thuần (không React): gọi `onTick(now())` mỗi `ms` tới khi `stop()`. `timers` tiêm vào để test. */
export interface TickerDeps { setInterval: typeof setInterval; clearInterval: typeof clearInterval; now: () => number }
export function startTicker(onTick: (now: number) => void, ms = 1000, deps: TickerDeps = { setInterval, clearInterval, now: Date.now }): () => void {
  onTick(deps.now());
  const h = deps.setInterval(() => onTick(deps.now()), ms);
  return () => deps.clearInterval(h);
}

// ───────────────────────── Icon SVG đã lọc → cây an toàn ─────────────────────────
export function byteLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3;
  }
  return n;
}
export interface SvgNode { tag: string; attrs: Record<string, string>; children: SvgNode[] }
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%?$/;
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]*$/;
const NUMBER_LIST = /^[0-9eE+\-.,\s]*$/;
/** Thuộc tính cho phép → (tên prop của React, hàm chuẩn hóa giá trị | null = bỏ). */
const ATTRS: Record<string, [string, (v: string) => string | null]> = {
  d: ["d", (v) => (v.length <= LA_LIMITS.svgMaxBytes && PATH_DATA.test(v) ? v : null)],
  points: ["points", (v) => (NUMBER_LIST.test(v) ? v : null)],
  viewBox: ["viewBox", (v) => (NUMBER_LIST.test(v) && v.trim().split(/[\s,]+/).length === 4 ? v : null)],
  fill: ["fill", (v) => (v.trim() === "none" ? "none" : "currentColor")],
  stroke: ["stroke", (v) => (v.trim() === "none" ? "none" : "currentColor")],
  "stroke-linecap": ["strokeLinecap", (v) => (["butt", "round", "square"].includes(v) ? v : null)],
  "stroke-linejoin": ["strokeLinejoin", (v) => (["miter", "round", "bevel"].includes(v) ? v : null)],
  "fill-rule": ["fillRule", (v) => (["nonzero", "evenodd"].includes(v) ? v : null)],
  "clip-rule": ["clipRule", (v) => (["nonzero", "evenodd"].includes(v) ? v : null)],
  opacity: ["opacity", (v) => (NUMBER.test(v) ? v : null)],
  "fill-opacity": ["fillOpacity", (v) => (NUMBER.test(v) ? v : null)],
  "stroke-opacity": ["strokeOpacity", (v) => (NUMBER.test(v) ? v : null)],
  "stroke-width": ["strokeWidth", (v) => (NUMBER.test(v) ? v : null)],
};
for (const n of ["cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height"]) ATTRS[n] = [n, (v) => (NUMBER.test(v) ? v : null)];

const MAX_SVG_NODES = 64, MAX_SVG_DEPTH = 5;
/**
 * Phân tích chuỗi SVG (main đã lọc) thành cây chỉ gồm thẻ/thuộc tính trong danh sách trắng; KHÔNG dùng innerHTML.
 * Thẻ lạ (script, style, use, image, foreignObject…), chú thích/CDATA/thực thể, nhiều gốc, quá sâu/quá nhiều nút → null (hiện icon mặc định).
 * Màu mọi nơi quy về `currentColor`/`none` (theo màu chữ của island, không rò màu hay url(#…)).
 */
export function parseSafeSvg(src: string): SvgNode | null {
  if (typeof src !== "string" || byteLength(src) > LA_LIMITS.svgMaxBytes || src.includes("&")) return null;
  let root: SvgNode | null = null;
  const stack: SvgNode[] = [];
  let count = 0, i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) break;
    if (src[lt + 1] === "!" || src[lt + 1] === "?") return null;
    const gt = src.indexOf(">", lt);
    if (gt < 0) return null;
    const inner = src.slice(lt + 1, gt);
    i = gt + 1;
    if (inner.startsWith("/")) {
      const name = inner.slice(1).trim();
      const top = stack.pop();
      if (!top || top.tag !== name) return null;
      continue;
    }
    const self = inner.endsWith("/");
    const body = self ? inner.slice(0, -1) : inner;
    const m = /^([a-zA-Z][a-zA-Z0-9]*)([\s\S]*)$/.exec(body);
    if (!m) return null;
    const tag = m[1]!;
    if (!SVG_TAGS.has(tag)) return null;
    if (++count > MAX_SVG_NODES || stack.length >= MAX_SVG_DEPTH) return null;
    const attrs: Record<string, string> = {};
    let rest = m[2]!;
    const re = /\s*([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
    for (let pos = 0; pos < rest.length;) {
      re.lastIndex = pos;
      const am = re.exec(rest);
      if (!am) { if (rest.slice(pos).trim() === "") break; return null; }
      pos = re.lastIndex;
      const spec = ATTRS[am[1]!];
      if (!spec) continue; // xmlns, id, class, style, on*, href… bị bỏ
      const val = spec[1](am[2] ?? am[3] ?? "");
      if (val !== null) attrs[spec[0]] = val;
    }
    const node: SvgNode = { tag, attrs, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (root) return null;
    else root = node;
    if (!self) stack.push(node);
  }
  return stack.length === 0 && root && root.tag === "svg" ? root : null;
}

/** Tên icon hiển thị (danh sách trắng); lạ → icon mặc định theo loại. */
export function iconNameFor(icon: LaIcon | undefined, kind: LaKind): string {
  return icon && "name" in icon && KNOWN_ICONS.has(icon.name) ? icon.name : KIND_ICON[kind];
}

// ───────────────────────── Cài đặt cổng ─────────────────────────
/** Cổng hợp lệ 1024..65535 (số nguyên thuần chữ số), nếu không → null. */
export function parsePort(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1024 && n <= 65535 ? n : null;
}

// ───────────────────────── Plugin ─────────────────────────
export const isSensitive = (p: LaPermission): boolean => LA_SENSITIVE_PERMISSIONS.includes(p);
/** Bật/tắt MỘT quyền, giữ thứ tự chuẩn, không tự bật quyền nào khác (quyền nhạy cảm phải bật riêng). */
export function setPermission(list: readonly LaPermission[], p: LaPermission, on: boolean): LaPermission[] {
  const set = new Set(list);
  if (on) set.add(p); else set.delete(p);
  return LA_PERMISSIONS.filter((x) => set.has(x));
}
export const losesWrite = (prev: readonly LaPermission[], next: readonly LaPermission[]): boolean => prev.includes("liveActivity.write") && !next.includes("liveActivity.write");
/** Slug plugin: chữ thường, số, `-`; 2..32 ký tự; không bắt đầu/kết thúc bằng `-`. */
export const isValidPluginName = (s: string): boolean => /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/.test(s);
export function parseHosts(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((h) => h.trim().toLowerCase()).filter((h) => /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(h)))].slice(0, 16);
}
const PLUGIN_STATES: readonly LaPluginState[] = ["active", "disabled", "revoked"];
export function parsePlugins(v: unknown): LaPluginView[] {
  if (!Array.isArray(v)) return [];
  const out: LaPluginView[] = [];
  for (const x of v.slice(0, 200)) {
    const r = rec(x);
    const id = clip(r.id, 64);
    if (!id) continue;
    const state = oneOf(r.state, PLUGIN_STATES) ?? (r.enabled === false ? "disabled" : "active");
    const perms = (Array.isArray(r.permissions) ? r.permissions : []).filter((p): p is LaPermission => (LA_PERMISSIONS as readonly unknown[]).includes(p));
    const lastSeenAt = num(r.lastSeenAt), revokedAt = num(r.revokedAt);
    out.push({
      id, name: clip(r.name, 64) || id, tokenPrefix: clip(r.tokenPrefix, 16), permissions: LA_PERMISSIONS.filter((p) => perms.includes(p)),
      networkHosts: (Array.isArray(r.networkHosts) ? r.networkHosts : []).filter((h): h is string => typeof h === "string").map((h) => h.slice(0, 253)).slice(0, 16),
      enabled: r.enabled !== false, origin: r.origin === "manifest" ? "manifest" : "manual", createdAt: num(r.createdAt) ?? 0,
      state, activeCount: Math.max(0, Math.floor(num(r.activeCount) ?? 0)),
      ...(typeof r.version === "string" ? { version: r.version.slice(0, 32) } : {}),
      ...(typeof r.author === "string" ? { author: r.author.slice(0, 80) } : {}),
      ...(typeof r.description === "string" ? { description: r.description.slice(0, 300) } : {}),
      ...(lastSeenAt !== undefined ? { lastSeenAt } : {}), ...(revokedAt !== undefined ? { revokedAt } : {}),
    });
  }
  return out;
}
export type Age = { unit: "now" } | { unit: "s" | "m" | "h" | "d"; n: number };
/** Khoảng cách thời gian dạng thô (vừa xong / giây / phút / giờ / ngày) để i18n ghép chữ. */
export function ageOf(at: number, now: number): Age {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 5) return { unit: "now" };
  if (s < 60) return { unit: "s", n: s };
  if (s < 3600) return { unit: "m", n: Math.floor(s / 60) };
  if (s < 86400) return { unit: "h", n: Math.floor(s / 3600) };
  return { unit: "d", n: Math.floor(s / 86400) };
}
export function parseStatus(v: unknown): LaStatus | null {
  const r = rec(v);
  if (typeof r.enabled !== "boolean") return null;
  const port = num(r.port);
  return {
    enabled: r.enabled, listening: r.listening === true, ...(port !== undefined ? { port } : {}), ...(typeof r.error === "string" && r.error ? { error: r.error.slice(0, 200) } : {}),
    activityCount: Math.max(0, Math.floor(num(r.activityCount) ?? 0)), pluginCount: Math.max(0, Math.floor(num(r.pluginCount) ?? 0)), protocol: r.protocol === true,
  };
}

// ───────────────────────── Connector ─────────────────────────
const CONNECTOR_STATUS: readonly LaConnectorStatus[] = ["off", "starting", "running", "retrying", "stopped"];
export const CONNECTOR_STATUS_ICON: Record<LaConnectorStatus, string> = { off: "stop", starting: "history", running: "check", retrying: "history", stopped: "warn" };
/** Luôn trả đủ mọi connector theo thứ tự chuẩn; connector main chưa báo = "off". */
export function parseConnectors(v: unknown): LaConnectorView[] {
  const byId = new Map<string, LaConnectorView>();
  for (const x of Array.isArray(v) ? v.slice(0, 32) : []) {
    const r = rec(x);
    const id = oneOf(r.id, LA_CONNECTOR_IDS);
    if (!id) continue;
    byId.set(id, {
      id, enabled: r.enabled === true, status: oneOf(r.status, CONNECTOR_STATUS) ?? "off", restarts: Math.max(0, Math.min(LA_CONNECTOR_MAX_RESTARTS * 10, Math.floor(num(r.restarts) ?? 0))),
      ...(typeof r.reason === "string" && r.reason ? { reason: r.reason.slice(0, 200) } : {}),
    });
  }
  return LA_CONNECTOR_IDS.map((id): LaConnectorView => byId.get(id) ?? { id: id as LaConnectorId, enabled: false, status: "off", restarts: 0 });
}

// ───────────────────────── Viên thuốc ─────────────────────────
/** `summary.progress` (0..1) của hoạt động chính → phần trăm nguyên; vắng hoặc không hợp lệ → undefined (viên thuốc vẽ như cũ). */
export function pillProgressPercent(summary: { progress?: unknown } | undefined): number | undefined {
  return typeof summary?.progress === "number" ? percentOf(summary.progress) : undefined;
}


/** Khóa i18n của một quyền: "liveActivity.write" → "perm_liveActivity_write" (+ hậu tố "_d" cho mô tả). */
export const permKey = (p: LaPermission, suffix = ""): string => `perm_${p.replace(".", "_")}${suffix}`;
