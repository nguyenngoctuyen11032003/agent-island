/**
 * Mạng cho kênh điện thoại (Prompt 14.3): liệt kê giao diện, nhận diện mạng "Công cộng" của Windows, chọn ĐÚNG MỘT giao diện để nghe
 * (không bao giờ 0.0.0.0 / ::), và quy tắc bật/tắt cổng.
 */
import { execFile } from "node:child_process";
import { isIP } from "node:net";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import type { NetIface } from "../../core/m7-types";
import { ipBytes } from "./tls";

export type { NetIface };
/** `NetIface` + mặt nạ mạng con (nếu hệ điều hành cho biết). Tách riêng để không đổi hợp đồng `m7-types`. */
export type NetIfaceEx = NetIface & { netmask?: string };

// ---------------------------------------------------------------- địa chỉ

/** Bỏ vùng `%zone` và tiền tố `::ffff:` của IPv4 ánh xạ. */
export const normalizeAddress = (a: string): string => a.replace(/%.*$/, "").replace(/^::ffff:/i, "");

/** Địa chỉ đại diện "mọi giao diện": cấm tuyệt đối làm địa chỉ nghe. */
export const isWildcard = (a: string): boolean => {
  const n = normalizeAddress(a.trim());
  return n === "" || n === "0.0.0.0" || n === "::" || n === "[::]" || /^0+(\.0+){3}$/.test(n) || /^(0*:)+0*$/.test(n);
};

export const isLoopback = (a: string): boolean => {
  const n = normalizeAddress(a);
  return /^127\./.test(n) || n === "::1";
};

/** Mạng riêng (RFC 1918, ULA fc00::/7) hoặc loopback. Không gồm link-local (169.254/fe80: không ổn định, IPv6 cần vùng). */
export const isPrivateAddress = (a: string): boolean => {
  const n = normalizeAddress(a);
  if (isLoopback(n)) return true;
  if (isIP(n) === 4) return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n);
  return /^f[cd][0-9a-f]{2}:/i.test(n);
};

// ---------------------------------------------------------------- nguồn kết nối có cùng mạng con không

/** `a` và `b` có cùng tiền tố mạng theo `mask` không? `null` nếu một trong ba giá trị không phải địa chỉ/mặt nạ hợp lệ hoặc khác họ địa chỉ. */
export function sameNetwork(a: string, b: string, mask: string): boolean | null {
  const x = ipBytes(normalizeAddress(a)), y = ipBytes(normalizeAddress(b)), m = ipBytes(mask);
  if (!x || !y || !m || x.length !== y.length) return null;
  if (m.length !== x.length) return null;
  for (let i = 0; i < x.length; i++) if (((x[i]! ^ y[i]!) & m[i]!) !== 0) return false;
  return true;
}

/**
 * Nguồn `remote` có được phép nói chuyện với máy chủ đang nghe ở `listenAddress` không?
 * Luật: phải là địa chỉ mạng riêng VÀ (nếu biết mặt nạ của giao diện đang nghe) cùng mạng con với giao diện đó.
 * Mặt nạ có mà hỏng → từ chối (đóng khi không chắc). Không có mặt nạ (nguồn liệt kê giả/cũ) → giữ luật "mạng riêng".
 */
export function sourceAllowed(remote: string, listenAddress: string, all: NetIface[]): boolean {
  const r = normalizeAddress(remote);
  if (!isPrivateAddress(r)) return false;
  const own = all.find((i) => normalizeAddress(i.address) === normalizeAddress(listenAddress)) as NetIfaceEx | undefined;
  const mask = own?.netmask;
  if (!own || !mask) return true;
  return sameNetwork(r, own.address, mask) === true;
}

// ---------------------------------------------------------------- liệt kê giao diện

const VIRTUAL_NAME = /vethernet|vmware|virtualbox|vbox|wsl|hyper-?v|docker|default switch|vmnet|virbr|\bveth|\bbr-|loopback|isatap|teredo|6to4|bluetooth|npcap|host-only|\bvpn\b|tap-windows|\btap\d|\btun\d|wireguard|tailscale|zerotier|hamachi|virtual/i;
/** OUI của máy ảo phổ biến: VMware, VirtualBox, Hyper-V, Docker/QEMU. */
const VIRTUAL_MAC = /^(00:05:69|00:0c:29|00:1c:14|00:50:56|08:00:27|0a:00:27|00:15:5d|02:42|52:54:00)/i;

export function likelyVirtual(name: string, mac?: string): boolean {
  return VIRTUAL_NAME.test(name) || (!!mac && VIRTUAL_MAC.test(mac));
}

/** Liệt kê mọi địa chỉ (bỏ IPv6 link-local vì cần vùng). `src` tiêm được để test. */
export function listInterfaces(src: () => NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces): NetIfaceEx[] {
  const out: NetIfaceEx[] = [];
  for (const [name, list] of Object.entries(src())) {
    for (const i of list ?? []) {
      // Node 18.0–18.3 trả family là số 4/6; bản hiện nay là chuỗi.
      const fam = i.family as string | number;
      const family: "IPv4" | "IPv6" = fam === 4 || fam === "IPv4" ? "IPv4" : "IPv6";
      if (family === "IPv6" && /^fe80:/i.test(i.address)) continue;
      out.push({ name, address: i.address, family, internal: i.internal, likelyVirtual: likelyVirtual(name, i.mac), ...(i.netmask ? { netmask: i.netmask } : {}) });
    }
  }
  return out;
}

/** Những giao diện đáng đưa cho người dùng chọn: mạng riêng, không phải loopback/link-local. Thật trước, ảo sau; IPv4 trước IPv6. */
export function selectableInterfaces(all: NetIface[]): NetIface[] {
  return all
    .filter((i) => !i.internal && isPrivateAddress(i.address) && !isLoopback(i.address))
    .sort((a, b) => Number(a.likelyVirtual) - Number(b.likelyVirtual) || Number(a.family === "IPv6") - Number(b.family === "IPv6"));
}

// ---------------------------------------------------------------- chọn địa chỉ nghe

export type ResolveFail = "none" | "wildcard" | "not-found" | "not-private";
export type ResolveResult = { ok: true; address: string; iface: NetIface } | { ok: false; reason: ResolveFail };

/**
 * `choice` là tên giao diện ("Wi-Fi") hoặc địa chỉ IP. Chỉ chấp nhận địa chỉ THẬT SỰ có trên máy và thuộc mạng riêng (hoặc loopback, để test).
 * Địa chỉ đại diện ("", 0.0.0.0, ::) bị từ chối: "chưa chọn" nghĩa là KHÔNG nghe.
 */
export function resolveListenAddress(choice: string, all: NetIface[]): ResolveResult {
  const c = (choice ?? "").trim();
  if (!c) return { ok: false, reason: "none" };
  if (isWildcard(c)) return { ok: false, reason: "wildcard" };
  const n = normalizeAddress(c);
  let hits = all.filter((i) => normalizeAddress(i.address) === n);
  if (!hits.length) hits = all.filter((i) => i.name.toLowerCase() === c.toLowerCase()).sort((a, b) => Number(a.family === "IPv6") - Number(b.family === "IPv6"));
  const private_ = hits.filter((i) => isPrivateAddress(i.address) && !isWildcard(i.address));
  if (!hits.length) return { ok: false, reason: "not-found" };
  const pick = private_[0];
  if (!pick) return { ok: false, reason: "not-private" };
  return { ok: true, address: normalizeAddress(pick.address), iface: pick };
}

/** Dùng ngay trước `listen`: ném lỗi nếu địa chỉ là đại diện, không có trên máy hoặc không thuộc mạng riêng. */
export function assertListenable(address: string, all: NetIface[]): void {
  if (isWildcard(address)) throw new ListenRefused("wildcard");
  if (!isIP(normalizeAddress(address))) throw new ListenRefused("not-found");
  const r = resolveListenAddress(address, all);
  if (!r.ok) throw new ListenRefused(r.reason);
}

export class ListenRefused extends Error {
  constructor(readonly reason: ResolveFail) { super(`listen-refused:${reason}`); this.name = "ListenRefused"; }
}

// ---------------------------------------------------------------- mạng "Công cộng" của Windows

export type NetworkCategory = "public" | "private" | "domain" | "unknown";
export interface NetworkProfile { alias: string; category: NetworkCategory }
/** Chạy một lệnh, trả stdout; ném lỗi khi thất bại/hết giờ. Tách ra để test. */
export type RunPowerShell = (script: string, timeoutMs: number) => Promise<string>;

export const NET_PROFILE_SCRIPT =
  "Get-NetConnectionProfile | ForEach-Object { [pscustomobject]@{ a = $_.InterfaceAlias; c = $_.NetworkCategory.ToString() } } | ConvertTo-Json -Compress";

/** MỘT lần gọi PowerShell không thường trú (thoát ngay sau khi chạy). */
export const runPowerShell: RunPowerShell = (script, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], { timeout: timeoutMs, windowsHide: true, maxBuffer: 256 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout));
    });
  });

const toCategory = (v: unknown): NetworkCategory => {
  const s = String(v ?? "").toLowerCase();
  if (s === "public" || s === "0") return "public";
  if (s === "private" || s === "1") return "private";
  if (s.startsWith("domain") || s === "2") return "domain";
  return "unknown";
};

/** Phân tích đầu ra JSON (đối tượng đơn hoặc mảng). Rác → []. */
export function parseNetworkProfiles(out: string): NetworkProfile[] {
  try {
    const j = JSON.parse(out.trim() || "[]") as unknown;
    const arr = Array.isArray(j) ? j : [j];
    return arr
      .filter((x): x is { a?: unknown; c?: unknown } => !!x && typeof x === "object")
      .map((x) => ({ alias: String(x.a ?? ""), category: toCategory(x.c) }));
  } catch { return []; }
}

/**
 * Mạng của giao diện `ifaceName` có phải "Công cộng" không. Thất bại/hết giờ/không phải Windows → "unknown" (không đoán).
 * Không khớp được tên giao diện: nếu MỌI hồ sơ đều Công cộng thì "public", còn lại "unknown".
 */
export async function detectNetworkCategory(
  ifaceName: string,
  opts: { run?: RunPowerShell; platform?: string; timeoutMs?: number } = {},
): Promise<NetworkCategory> {
  if ((opts.platform ?? process.platform) !== "win32") return "unknown";
  try {
    const profiles = parseNetworkProfiles(await (opts.run ?? runPowerShell)(NET_PROFILE_SCRIPT, opts.timeoutMs ?? 6000));
    if (!profiles.length) return "unknown";
    const own = profiles.find((p) => p.alias.toLowerCase() === ifaceName.toLowerCase());
    if (own) return own.category;
    return profiles.every((p) => p.category === "public") ? "public" : "unknown";
  } catch { return "unknown"; }
}

/** Bộ nhớ đệm có hạn cho kết quả trên (cổng trạng thái bị hỏi liên tục; không gọi PowerShell mỗi lần). */
export function cachedNetworkCategory(detect: (ifaceName: string) => Promise<NetworkCategory>, ttlMs = 30_000, now: () => number = Date.now) {
  const cache = new Map<string, { at: number; v: Promise<NetworkCategory> }>();
  return (ifaceName: string): Promise<NetworkCategory> => {
    const hit = cache.get(ifaceName);
    if (hit && now() - hit.at < ttlMs) return hit.v;
    const v = detect(ifaceName);
    cache.set(ifaceName, { at: now(), v });
    return v;
  };
}

// ---------------------------------------------------------------- khi nào được nghe

export interface ListenInputs {
  enabled: boolean;
  tlsOk: boolean;
  addressOk: boolean;
  pairedDevices: number;
  pairingOpen: boolean;
}
/** Chỉ nghe khi: bật + có TLS + có giao diện hợp lệ + (có thiết bị đã ghép HOẶC phiên ghép đang mở). */
export const shouldListen = (i: ListenInputs): boolean => i.enabled && i.tlsOk && i.addressOk && (i.pairedDevices > 0 || i.pairingOpen);
