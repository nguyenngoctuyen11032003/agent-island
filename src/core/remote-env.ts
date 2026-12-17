// Phần THUẦN của M6-remote (10.4): đọc .wslconfig, chọn chế độ mạng WSL2, chọn địa chỉ nghe an toàn, kiểm tra địa chỉ riêng, làm sạch nhãn.
// Không import electron/fs/os: dữ liệu (văn bản .wslconfig, bảng giao diện mạng) do chỗ gọi truyền vào nên test được hoàn toàn.
//
// Nguồn: https://learn.microsoft.com/en-us/windows/wsl/networking và https://learn.microsoft.com/en-us/windows/wsl/wsl-config
//  - Mặc định WSL2 dùng NAT: 127.0.0.1 của Windows KHÔNG tới được từ trong WSL; phải dùng địa chỉ máy chủ Windows trên vEthernet,
//    lấy từ phía WSL bằng `ip route show | grep -i default | awk '{ print $3}'`.
//  - `networkingMode=mirrored` (Windows 11 22H2+): từ Linux nối tới máy chủ Windows bằng 127.0.0.1 (IPv6 ::1 thì không).
//  - `networkingMode` nhận: none, nat, bridged (đã lỗi thời), mirrored, consomme (trước đây gọi virtioproxy). Giá trị lạ => NAT.
import type { RemoteEnv, RemoteKind } from "./agent-types";

export type WslNetworking = "nat" | "mirrored" | "bridged" | "consomme" | "none";
export interface WslConfigInfo {
  /** Chế độ khai trong .wslconfig; thiếu khóa/tệp => "nat" (mặc định của WSL), giá trị lạ => "nat" (đúng cách WSL hiểu). */
  networkingMode: WslNetworking;
  /** Có khai khóa networkingMode trong [wsl2] hay không. */
  declared: boolean;
  /** Giá trị gốc (đã cắt, chỉ để hiển thị). */
  raw?: string;
}

/** Đọc .wslconfig (INI): chỉ mục [wsl2], khóa không phân biệt hoa thường, bỏ chú thích `#`/`;`, bỏ dấu nháy. Không bao giờ ném lỗi. */
export function parseWslConfig(text: string | null | undefined): WslConfigInfo {
  const info: WslConfigInfo = { networkingMode: "nat", declared: false };
  if (typeof text !== "string") return info;
  let section = "";
  for (const rawLine of text.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const sec = /^\[([^\]]*)\]\s*(?:[#;].*)?$/.exec(line);
    if (sec) { section = sec[1]!.trim().toLowerCase(); continue; }
    if (section !== "wsl2") continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    if (line.slice(0, eq).trim().toLowerCase() !== "networkingmode") continue;
    let v = line.slice(eq + 1).trim();
    v = v.replace(/\s+[#;].*$/, "").trim().replace(/^["']|["']$/g, "").trim();
    info.declared = true;
    info.raw = v.slice(0, 40);
    const k = v.toLowerCase();
    // Dòng khai SAU thắng (WSL đọc tuần tự).
    info.networkingMode = k === "mirrored" ? "mirrored" : k === "bridged" ? "bridged" : k === "none" ? "none" : k === "consomme" || k === "virtioproxy" ? "consomme" : "nat";
  }
  return info;
}

export type WslModeSetting = "auto" | "mirrored" | "nat";
export interface WslModeResolution {
  /** "unsupported": none/bridged/consomme — không có cách nối an toàn tự động; dùng `ssh -R` hoặc đổi sang mirrored/nat. */
  mode: "nat" | "mirrored" | "unsupported";
  source: "forced" | "wslconfig";
  /** Chế độ .wslconfig thật sự khai (để hiển thị khi bị ép khác đi). */
  detected: WslNetworking;
  /** Ép khác với .wslconfig: cảnh báo vì kịch bản có thể không tới được. */
  mismatch: boolean;
}

export function resolveWslMode(setting: WslModeSetting, config: WslConfigInfo): WslModeResolution {
  const detected = config.networkingMode;
  if (setting === "mirrored" || setting === "nat") {
    return { mode: setting, source: "forced", detected, mismatch: detected !== setting };
  }
  const mode = detected === "nat" ? "nat" : detected === "mirrored" ? "mirrored" : "unsupported";
  return { mode, source: "wslconfig", detected, mismatch: false };
}

// ---------------------------------------------------------------- Địa chỉ IPv4

/** "a.b.c.d" chuẩn (không số 0 đầu, 0..255) → 4 octet, ngược lại null. */
export function parseIPv4(s: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const o: number[] = [];
  for (let i = 1; i <= 4; i++) {
    const p = m[i]!;
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (n > 255) return null;
    o.push(n);
  }
  return o as [number, number, number, number];
}

export const isLoopbackAddr = (ip: string): boolean => { const o = parseIPv4(ip); return !!o && o[0] === 127; };

/** Địa chỉ RIÊNG theo RFC 1918 (10/8, 172.16/12, 192.168/16); `loopback: true` cho phép thêm 127/8. Không bao giờ nhận 0.0.0.0, link-local, CGNAT, công cộng. */
export function isPrivateAddr(ip: string, opts: { loopback?: boolean } = {}): boolean {
  const o = parseIPv4(ip);
  if (!o) return false;
  if (o[0] === 10) return true;
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
  if (o[0] === 192 && o[1] === 168) return true;
  return !!opts.loopback && o[0] === 127;
}

/** Dạng "::ffff:1.2.3.4" (địa chỉ nguồn của socket IPv6) → "1.2.3.4". Giá trị khác giữ nguyên (đã cắt, chữ thường). */
export function normalizeRemoteAddress(a: string | undefined | null): string {
  const s = String(a ?? "").trim().toLowerCase();
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  return m ? m[1]! : s;
}

/** Mặt nạ mạng "255.255.240.0" → độ dài tiền tố 20; mặt nạ không liền khối/hỏng → null. */
export function maskToPrefix(mask: string): number | null {
  const o = parseIPv4(mask);
  if (!o) return null;
  const n = ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
  let bits = 0;
  let seenZero = false;
  for (let i = 31; i >= 0; i--) {
    const b = (n >>> i) & 1;
    if (b === 1) { if (seenZero) return null; bits++; } else seenZero = true;
  }
  return bits;
}

/** `ip` nằm trong "a.b.c.d/n"? CIDR hỏng => false. */
export function ipInCidr(ip: string, cidr: string): boolean {
  const m = /^([\d.]+)\/(\d{1,2})$/.exec(cidr);
  const a = parseIPv4(ip);
  const b = m ? parseIPv4(m[1]!) : null;
  const len = m ? Number(m[2]) : -1;
  if (!a || !b || len < 0 || len > 32) return false;
  const toN = (o: number[]) => ((o[0]! << 24) | (o[1]! << 16) | (o[2]! << 8) | o[3]!) >>> 0;
  if (len === 0) return true;
  const mask = (0xffffffff << (32 - len)) >>> 0;
  return (toN(a) & mask) === (toN(b) & mask);
}

// ---------------------------------------------------------------- Địa chỉ nghe

/** Cùng hình dạng `os.networkInterfaces()` (chỉ trường cần dùng). */
export interface NetIface { address: string; netmask: string; family: string | number; internal: boolean; cidr?: string | null }
export type NetIfaces = Record<string, NetIface[] | undefined>;

export type ListenKind = "wsl" | "hyperv" | "docker";
export interface ListenCandidate {
  iface: string;
  address: string;
  netmask: string;
  /** Mạng nguồn được phép (địa chỉ mạng/tiền tố), ví dụ "172.29.240.0/20". */
  cidr: string;
  kind: ListenKind;
}

/** Tên giao diện ẢO cục bộ của Hyper-V đáng tin: vEthernet (WSL...), vEthernet (Default Switch), vEthernet (nat/Docker...). Loại vEthernet (External...) vì đó là cầu nối ra mạng LAN thật. */
export function classifyIface(name: string): ListenKind | null {
  const n = name.toLowerCase();
  if (/^vethernet/.test(n)) {
    if (/wsl/.test(n)) return "wsl";
    if (/docker|\bnat\b/.test(n)) return "docker";
    if (/default switch/.test(n)) return "hyperv";
    return null; // vEthernet (External), (LAN)... có thể thông ra LAN thật
  }
  if (/^docker\d*$|^br-[0-9a-f]+$/.test(n)) return "docker";
  return null;
}

const KIND_RANK: Record<ListenKind, number> = { wsl: 0, hyperv: 1, docker: 2 };

/**
 * Các địa chỉ có thể nghe cho listener thứ hai (chế độ NAT): CHỈ IPv4 RIÊNG, không "internal", trên giao diện ảo vEthernet WSL/Hyper-V/Docker.
 * Xếp WSL trước, rồi Default Switch, rồi Docker. Không bao giờ có 0.0.0.0, địa chỉ công cộng, địa chỉ link-local hay LAN thật.
 */
export function listenCandidates(ifaces: NetIfaces): ListenCandidate[] {
  const out: ListenCandidate[] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    const kind = classifyIface(name);
    if (!kind || !Array.isArray(list)) continue;
    for (const a of list) {
      if (!a || (a.family !== "IPv4" && a.family !== 4) || a.internal) continue;
      if (!isPrivateAddr(a.address)) continue;
      const prefix = maskToPrefix(a.netmask);
      const o = parseIPv4(a.address);
      if (prefix === null || prefix < 8 || prefix > 30 || !o) continue; // /8../30: loại mặt nạ lạ
      const n = ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
      const net = (n & ((0xffffffff << (32 - prefix)) >>> 0)) >>> 0;
      const netAddr = [net >>> 24, (net >>> 16) & 255, (net >>> 8) & 255, net & 255].join(".");
      out.push({ iface: name, address: a.address, netmask: a.netmask, cidr: `${netAddr}/${prefix}`, kind });
    }
  }
  return out.sort((x, y) => KIND_RANK[x.kind] - KIND_RANK[y.kind] || x.iface.localeCompare(y.iface) || x.address.localeCompare(y.address));
}

/** Địa chỉ nghe được chọn: người dùng chỉ định (phải nằm trong ứng viên) hoặc ứng viên đầu bảng. Không có => null (không mở listener). */
export function pickListenAddress(ifaces: NetIfaces, preferred?: string): ListenCandidate | null {
  const c = listenCandidates(ifaces);
  if (preferred) return c.find((x) => x.address === preferred) ?? null;
  return c.find((x) => x.kind === "wsl") ?? c[0] ?? null;
}

// ---------------------------------------------------------------- Máy chủ cho hook (bản sao logic trong hook/hook.js; có test đối chiếu)

/** Host hook từ xa được phép gửi token tới: localhost, host.docker.internal, IPv4 loopback hoặc riêng. Mọi thứ khác bị từ chối (token không bao giờ rời tới host lạ). */
export function isSafeHookHost(h: string): boolean {
  if (h === "localhost" || h === "host.docker.internal") return true;
  return isPrivateAddr(h, { loopback: true });
}

// ---------------------------------------------------------------- Nhãn, định dạng

/** Nhãn hiện trên thẻ phiên: bỏ ký tự điều khiển/định dạng hai chiều/vô hình, gộp khoảng trắng, ≤ 40 ký tự (theo điểm mã). Rỗng => "". */
export function sanitizeLabel(s: unknown): string {
  if (typeof s !== "string") return "";
  const clean = s
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(clean).slice(0, 40).join("").trim();
}

export const REMOTE_KINDS: readonly RemoteKind[] = ["wsl", "ssh", "container"];
export const isRemoteKind = (v: unknown): v is RemoteKind => typeof v === "string" && (REMOTE_KINDS as readonly string[]).includes(v);

/** Nhãn mặc định gợi ý khi người dùng để trống. */
export function defaultLabel(kind: RemoteKind): string {
  return kind === "wsl" ? "WSL" : kind === "ssh" ? "ssh" : "container";
}

/** Chuỗi an toàn để đặt trong nháy đơn của bash: `'` → `'\''`. Ký tự NUL/xuống dòng bị loại. */
export function shQuote(s: string): string {
  return `'${s.replace(/[\u0000\r\n]/g, "").replace(/'/g, `'\\''`)}'`;
}

// ---------------------------------------------------------------- Kiểu dữ liệu IPC (dùng chung main/renderer)

export interface ListenerStatus {
  state: "off" | "listening" | "unavailable";
  /** Lý do khi không nghe: disabled | not-needed (mirrored/ssh/container dùng 127.0.0.1) | unsupported-mode | no-address | error. */
  reason?: "disabled" | "not-needed" | "unsupported-mode" | "no-address" | "error";
  address?: string;
  port?: number;
  iface?: string;
  cidr?: string;
  error?: string;
}

export interface RemoteStatus {
  enabled: boolean;
  port: number;
  wsl: { setting: WslModeSetting; detected: WslNetworking; declared: boolean; mode: WslModeResolution["mode"]; source: WslModeResolution["source"]; mismatch: boolean; configFound: boolean };
  listener: ListenerStatus;
  candidates: ListenCandidate[];
  envs: { total: number; active: number; revoked: number; lastSeenAt?: number };
  /** Lệnh tường lửa (PowerShell quản trị, NGƯỜI DÙNG tự chạy) khi ở chế độ NAT và có địa chỉ nghe. */
  firewallCommand?: string;
}

export type CreateResult =
  | { ok: true; env: RemoteEnv; /** CHỈ trả một lần. */ token: string; script: string; host: string; sshCommand?: string; firewallCommand?: string }
  | { ok: false; error: "limit" | "kind" | "wsl-unsupported" | "internal" };

export type ScriptResultDto =
  | { ok: true; env: RemoteEnv; script: string; host: string; sshCommand?: string; firewallCommand?: string }
  | { ok: false; error: "notfound" | "revoked" | "bad-token" | "kind" | "limit" | "wsl-unsupported" | "internal" };

