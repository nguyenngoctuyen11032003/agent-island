/**
 * Mô hình thuần của mục Cài đặt › Điện thoại (14.3): định dạng, kiểm tên, lọc nhật ký, chọn giao diện mạng, ánh xạ trạng thái → khối giao diện.
 * KHÔNG import React/Electron: test trực tiếp (tests/pair-ui/model.test.ts). Thời gian là mili-giây UTC; `now` luôn do người gọi đưa vào.
 */
import { PAIRING_CODE_TTL_MS, type NetIface, type PairStatus, type PairingLogEntry, type PairingLogKind, type PairingSettings, type PhoneDevice } from "../../core/m7-types";

// ---------------------------------------------------------------- Mã ghép và đếm ngược

const CODE_RE = /^\d{6}$/;

/** Mã hợp lệ = đúng 6 chữ số. Bất cứ thứ gì khác (rỗng, dài, có chữ) coi như KHÔNG có mã: không bao giờ hiện chuỗi lạ như một mã. */
export function validCode(code: unknown): code is string { return typeof code === "string" && CODE_RE.test(code); }

/** "123456" → "123 456" (dễ đọc, dễ gõ). Mã không hợp lệ → "". */
export function formatCode(code: string | undefined): string { return validCode(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : ""; }

/** "123456" → "1 2 3 4 5 6": nhãn cho trình đọc màn hình (đọc từng chữ số, không đọc "một trăm hai mươi ba"). */
export function spokenCode(code: string | undefined): string { return validCode(code) ? code.split("").join(" ") : ""; }

/** Số mili-giây → "m:ss" (làm tròn LÊN giây, không âm). 119 400 → "2:00"; 1 → "0:01"; 0 → "0:00". */
export function formatCountdown(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Mốc thông báo cho trình đọc màn hình: chuỗi chỉ đổi ở các mốc nên aria-live KHÔNG đọc từng giây. */
export type CountdownBucket = "gt1m" | "lt1m" | "lt30s" | "lt10s" | "expired";
export function countdownBucket(remainingMs: number): CountdownBucket {
  if (!(remainingMs > 0)) return "expired";
  if (remainingMs > 60_000) return "gt1m";
  if (remainingMs > 30_000) return "lt1m";
  if (remainingMs > 10_000) return "lt30s";
  return "lt10s";
}

/** Phần còn lại của đồng hồ tiến độ (0..1). */
export function codeFraction(remainingMs: number, ttl: number = PAIRING_CODE_TTL_MS): number {
  if (!(ttl > 0) || !Number.isFinite(remainingMs)) return 0;
  return Math.min(1, Math.max(0, remainingMs / ttl));
}

// ---------------------------------------------------------------- Thời gian

export type RelKey = "never" | "t_now" | "t_min" | "t_hour" | "t_day";
/** Thời gian tương đối dạng khóa i18n + số. `at` ≤ 0 hoặc không hợp lệ = chưa từng. Giờ tương lai (lệch đồng hồ) coi như "vừa xong". */
export function relativeTime(at: number | undefined, now: number): { key: RelKey; n?: number } {
  if (!at || !Number.isFinite(at) || at <= 0) return { key: "never" };
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 45) return { key: "t_now" };
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return { key: "t_min", n: m };
  const h = Math.round(s / 3600);
  if (h < 24) return { key: "t_hour", n: h };
  return { key: "t_day", n: Math.round(s / 86_400) };
}

/** "12/05 09:30" (vi: ngày/tháng; en: tháng/ngày). Tự ghép từ các phần số nên không phụ thuộc dữ liệu ICU của máy. `tz` chỉ để test ổn định. */
export function formatWhen(ts: number | undefined, lang: "vi" | "en", tz?: string): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).formatToParts(new Date(ts));
    const g = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
    const date = lang === "vi" ? `${g("day")}/${g("month")}` : `${g("month")}/${g("day")}`;
    return `${date} ${g("hour")}:${g("minute")}`;
  } catch { return ""; }
}
/** "09:30". */
export function formatClock(ts: number, tz?: string): string {
  if (!Number.isFinite(ts)) return "";
  try { return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(ts)); } catch { return ""; }
}

// ---------------------------------------------------------------- Dấu vân tay

/** Số ký tự hex mỗi nhóm. Trang web trên điện thoại (ui-pair-net) PHẢI hiển thị cùng cách nhóm này để người dùng so mắt được. */
export const FP_GROUP = 4;
/** Số nhóm mỗi hàng khi hiện đầy đủ (SHA-256 = 64 hex = 16 nhóm = 2 hàng). */
export const FP_PER_ROW = 8;

/** Chỉ giữ chữ số hex, VIẾT HOA ("ab:cd 12" → "ABCD12"). */
export function normalizeFingerprint(fp: string | undefined): string { return (fp ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase(); }

/** "AB:CD:EF:01…" → ["ABCD","EF01",…]. Nhóm cuối có thể ngắn hơn. */
export function groupFingerprint(fp: string | undefined, size: number = FP_GROUP): string[] {
  const h = normalizeFingerprint(fp);
  const out: string[] = [];
  for (let i = 0; i < h.length; i += size) out.push(h.slice(i, i + size));
  return out;
}
/** Các hàng nhóm để hiện đầy đủ (mỗi hàng `perRow` nhóm). */
export function fingerprintRows(fp: string | undefined, perRow: number = FP_PER_ROW): string[][] {
  const g = groupFingerprint(fp);
  const rows: string[][] = [];
  for (let i = 0; i < g.length; i += perRow) rows.push(g.slice(i, i + perRow));
  return rows;
}
/** Rút gọn cho danh sách: `groups` nhóm đầu + "…" nếu còn nữa ("1A2B 3C4D…"). Không có hex → "". */
export function shortFingerprint(fp: string | undefined, groups = 2): string {
  const g = groupFingerprint(fp);
  if (g.length === 0) return "";
  return g.slice(0, groups).join(" ") + (g.length > groups ? "…" : "");
}
/** Dạng đầy đủ một dòng (cho title/tooltip và nhãn trình đọc màn hình). */
export function fullFingerprint(fp: string | undefined): string { return groupFingerprint(fp).join(" "); }

// ---------------------------------------------------------------- Tên thiết bị

export const DEVICE_NAME_MAX = 40;
export type NameError = "empty" | "long" | "dup" | "chars";
// Ký tự điều khiển và ký tự điều khiển chiều văn bản (có thể đánh lừa khi hiển thị tên).
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

/** Chuẩn hóa + kiểm tên. Khoảng trắng liên tiếp gộp một; trùng tên (không phân biệt hoa/thường) với thiết bị khác còn hiệu lực bị từ chối. */
export function validateDeviceName(raw: string, devices: readonly Pick<PhoneDevice, "id" | "name" | "revoked">[], selfId?: string): { ok: true; name: string } | { ok: false; reason: NameError } {
  if (BAD_CHARS.test(raw.replace(/\s/g, " "))) return { ok: false, reason: "chars" };
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name === "") return { ok: false, reason: "empty" };
  if ([...name].length > DEVICE_NAME_MAX) return { ok: false, reason: "long" };
  const low = name.toLocaleLowerCase();
  if (devices.some((d) => d.id !== selfId && !d.revoked && d.name.normalize("NFC").trim().toLocaleLowerCase() === low)) return { ok: false, reason: "dup" };
  return { ok: true, name };
}

/** Thiết bị còn hiệu lực, mới thấy gần nhất lên đầu (cùng giờ: mới ghép hơn lên trước). Thiết bị đã thu hồi bị bỏ. */
export function activeDevices(devices: readonly PhoneDevice[]): PhoneDevice[] {
  return devices.filter((d) => !d.revoked).sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0) || b.pairedAt - a.pairedAt || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- Nhật ký

export type LogGroup = "all" | "pairing" | "connect" | "decide" | "security";
export const LOG_GROUPS: readonly LogGroup[] = ["all", "pairing", "connect", "decide", "security"];
const KIND_GROUP: Record<PairingLogKind, Exclude<LogGroup, "all">> = {
  "pair-start": "pairing", "pair-ok": "pairing", "pair-fail": "pairing",
  connect: "connect", decide: "decide",
  revoke: "security", lockout: "security", reject: "security",
};
export const logGroupOf = (k: string): Exclude<LogGroup, "all"> | null => (KIND_GROUP as Record<string, Exclude<LogGroup, "all">>)[k] ?? null;

/** Bỏ cắt xén: loại ký tự điều khiển, cắt còn `max` ký tự. */
export function cleanDetail(s: string | undefined, max = 160): string {
  const t = (s ?? "").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return [...t].length > max ? [...t].slice(0, max - 1).join("") + "…" : t;
}

export interface LogFilter { group: LogGroup; query: string; deviceId?: string }
/** Lọc theo nhóm loại + từ khóa (tên thiết bị, địa chỉ nguồn, chi tiết) + thiết bị; sắp xếp mới nhất lên đầu, ổn định. */
export function filterLog(entries: readonly PairingLogEntry[], f: LogFilter): PairingLogEntry[] {
  const q = f.query.trim().toLocaleLowerCase();
  const tagged = entries.map((e, i) => ({ e, i }));
  return tagged
    .filter(({ e }) => (f.group === "all" || logGroupOf(e.kind) === f.group)
      && (!f.deviceId || e.deviceId === f.deviceId)
      && (q === "" || [e.deviceName, e.remote, e.detail].some((x) => (x ?? "").toLocaleLowerCase().includes(q))))
    .sort((a, b) => (b.e.at - a.e.at) || (b.i - a.i))
    .map(({ e }) => e);
}
/** Chỉ giữ mục trong `days` ngày gần nhất (cửa sổ hiển thị; việc xóa thật do lõi `prune`). */
export function withinKeepDays(entries: readonly PairingLogEntry[], days: number, now: number): PairingLogEntry[] {
  if (!(days > 0)) return [...entries];
  const from = now - days * 86_400_000;
  return entries.filter((e) => e.at >= from);
}
export const LOG_KEEP_OPTIONS: readonly number[] = [7, 30, 90, 180, 365];
/** Danh sách lựa chọn "giữ N ngày" có chứa giá trị hiện tại (nếu lạ) để ô chọn không hiện sai. */
export function keepDaysOptions(current: number): number[] {
  const set = new Set<number>(LOG_KEEP_OPTIONS);
  if (Number.isFinite(current) && current > 0) set.add(Math.round(current));
  return [...set].sort((a, b) => a - b);
}
/** Dòng nhật ký → khóa i18n + biến. Loại lạ (phiên bản sau thêm) → `log_unknown`. */
export function describeLog(e: PairingLogEntry): { key: string; name: string; remote: string; detail: string } {
  return { key: logGroupOf(e.kind) ? `log_${e.kind.replace("-", "_")}` : "log_unknown", name: cleanDetail(e.deviceName, 40), remote: cleanDetail(e.remote, 64), detail: cleanDetail(e.detail) };
}

// ---------------------------------------------------------------- Giao diện mạng

export type IfaceKind = "real" | "virtual" | "wsl";
const WILDCARD = new Set(["", "0.0.0.0", "::", "::0", "0:0:0:0:0:0:0:0", "*"]);
/** Địa chỉ "tất cả giao diện": KHÔNG bao giờ được chọn/hiện (14.3: không mặc định 0.0.0.0). */
export const isWildcardAddress = (a: string | undefined): boolean => WILDCARD.has((a ?? "").trim().toLowerCase());
const WSL_RE = /\bwsl\b|hyper-v.*wsl|vethernet \(wsl/i;
const VIRT_RE = /vethernet|virtualbox|vmware|vmnet|hyper-v|docker|veth|vpn|tap-|npcap|loopback pseudo|bluetooth/i;
export function ifaceKind(i: Pick<NetIface, "name" | "likelyVirtual">): IfaceKind {
  if (WSL_RE.test(i.name)) return "wsl";
  return i.likelyVirtual || VIRT_RE.test(i.name) ? "virtual" : "real";
}

/** Giao diện CÓ THỂ chọn: không loopback, không "tất cả", không link-local IPv6 (điện thoại không tới được). Thật trước ảo, IPv4 trước IPv6. */
export function selectableIfaces(list: readonly NetIface[]): NetIface[] {
  const rank = (i: NetIface) => (ifaceKind(i) === "real" ? 0 : ifaceKind(i) === "virtual" ? 2 : 3) + (i.family === "IPv4" ? 0 : 1);
  return list
    .filter((i) => !i.internal && !isWildcardAddress(i.address) && !/^fe80:/i.test(i.address.trim()))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.address.localeCompare(b.address));
}
/** Tìm giao diện đã lưu (theo địa chỉ hoặc theo tên, không phân biệt hoa/thường). */
export function matchIface(list: readonly NetIface[], saved: string): NetIface | null {
  const s = saved.trim().toLowerCase();
  if (s === "" || isWildcardAddress(s)) return null;
  return list.find((i) => i.address.toLowerCase() === s) ?? list.find((i) => i.name.toLowerCase() === s) ?? null;
}

/** Kết quả kênh `network`: chấp nhận boolean hoặc đối tượng; mọi thứ khác = không biết. */
export function normalizePublicNetwork(x: unknown): boolean | undefined {
  if (typeof x === "boolean") return x;
  if (x && typeof x === "object") {
    const o = x as { publicNetwork?: unknown; public?: unknown; category?: unknown };
    if (typeof o.publicNetwork === "boolean") return o.publicNetwork;
    if (typeof o.public === "boolean") return o.public;
    if (typeof o.category === "string") return /public|công cộng/i.test(o.category);
  }
  return undefined;
}

// ---------------------------------------------------------------- Ánh xạ trạng thái → khối giao diện

export type PhoneMode = "loading" | "error" | "ready";
export type PairBlock = "tls" | "disabled" | "need-perm" | "need-iface" | "iface-missing";
export type PairState = "blocked" | "locked" | "idle" | "active" | "expired";

export interface PhoneViewInput {
  load: "loading" | "ready" | "error";
  status: PairStatus | null;
  settings: PairingSettings;
  ifaces: readonly NetIface[];
  devices: readonly PhoneDevice[];
  /** Tính năng "Allow / Deny trên island" (điều kiện của tính năng cũ) đang bật. */
  permEnabled: boolean;
  now: number;
}
export interface IfaceOption { value: string; iface: NetIface; kind: IfaceKind }
export interface PhoneViewModel {
  mode: PhoneMode;
  /** Không dựng được TLS: tính năng bị tắt (hiện khối lỗi + cách sửa). */
  tlsError: boolean;
  /** Công tắc bật: giá trị hiển thị (luôn false khi TLS lỗi) và có bị khóa không. */
  enabled: boolean;
  toggleDisabled: boolean;
  publicWarning: boolean;
  iface: { options: IfaceOption[]; value: string; selected: NetIface | null; missing: boolean; kind: IfaceKind | null; noneAvailable: boolean };
  listen: { listening: boolean; url?: string };
  pair: { state: PairState; block?: PairBlock; code?: string; remainingMs: number; fraction: number; bucket: CountdownBucket; expiresAt?: number; lockedUntil?: number; certFingerprint?: string; url?: string; httpsUrl?: string };
  devices: PhoneDevice[];
  devicesView: "empty" | "list";
}

/** Chỉ chấp nhận URL https (QR/hiển thị): http trần hoặc địa chỉ "tất cả giao diện" bị loại. */
export function safeHttpsUrl(u: string | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" || isWildcardAddress(x.hostname.replace(/^\[|\]$/g, ""))) return undefined;
    return x.toString();
  } catch { return undefined; }
}

export function deriveView(i: PhoneViewInput): PhoneViewModel {
  const st = i.status;
  const tlsError = !!st && st.tlsOk === false;
  const enabled = !tlsError && i.settings.enabled;
  const options: IfaceOption[] = selectableIfaces(i.ifaces).map((x) => ({ value: x.address, iface: x, kind: ifaceKind(x) }));
  const selected = matchIface(options.map((o) => o.iface), i.settings.iface);
  const saved = i.settings.iface.trim();
  const missing = saved !== "" && !isWildcardAddress(saved) && !selected;
  const devices = activeDevices(i.devices);

  const code = st && validCode(st.code) ? st.code : undefined;
  const expiresAt = code && typeof st?.codeExpiresAt === "number" ? st.codeExpiresAt : undefined;
  const remainingMs = expiresAt !== undefined ? expiresAt - i.now : 0;
  const lockedUntil = st?.lockedUntil && st.lockedUntil > i.now ? st.lockedUntil : undefined;

  let block: PairBlock | undefined;
  if (tlsError) block = "tls";
  else if (!enabled) block = "disabled";
  else if (!i.permEnabled) block = "need-perm";
  else if (saved === "" || isWildcardAddress(saved)) block = "need-iface";
  else if (missing) block = "iface-missing";

  let state: PairState;
  if (block) state = "blocked";
  else if (code && expiresAt !== undefined) state = remainingMs > 0 ? "active" : "expired";
  else if (lockedUntil) state = "locked";
  else state = "idle";

  const httpsUrl = safeHttpsUrl(st?.url);
  return {
    mode: i.load === "error" ? "error" : i.load === "loading" || !st ? "loading" : "ready",
    tlsError, enabled, toggleDisabled: tlsError,
    publicWarning: !!st?.publicNetwork && enabled,
    iface: { options, value: selected ? selected.address : "", selected, missing, kind: selected ? ifaceKind(selected) : null, noneAvailable: options.length === 0 },
    listen: { listening: !!st?.listening && !!httpsUrl, url: httpsUrl },
    pair: {
      state, block, code: state === "active" || state === "expired" ? code : undefined,
      remainingMs: Math.max(0, remainingMs), fraction: codeFraction(remainingMs), bucket: countdownBucket(remainingMs), expiresAt, lockedUntil,
      certFingerprint: st?.certFingerprint, url: st?.url, httpsUrl,
    },
    devices, devicesView: devices.length === 0 ? "empty" : "list",
  };
}
