import { networkInterfaces } from "node:os";
import qrcode from "qrcode-generator";
import { likelyVirtual } from "../phone/net";

/**
 * Tiện ích mạng nội bộ + QR cho chia sẻ Kệ (`share.ts`, `../shelf.ts`).
 * Trước đây nằm trong `src/main/phone.ts` (PhoneLink cũ, đã xóa ở Gói H); chuyển nguyên văn, không đổi hành vi.
 */

const isPrivate = (ip: string) =>
  /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || ip === "::1" || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip);

/** Chỉ nhận kết nối từ mạng nội bộ (kể cả dạng ::ffff:192.168.x.x): nếu lỡ mở cổng ra Internet cũng không dùng được. */
export function isLocalPeer(addr: string | undefined): boolean {
  if (!addr) return false;
  return isPrivate(addr.replace(/^::ffff:/i, ""));
}

/** Địa chỉ IPv4 mạng nội bộ của máy: card thật trước card ảo (VirtualBox, Hyper-V, WSL… điện thoại không tới được), rồi 192.168 → 10 → 172.16. */
export function lanAddress(ifaces: NodeJS.Dict<import("node:os").NetworkInterfaceInfo[]> = networkInterfaces()): string | null {
  const all: Array<{ address: string; virtual: boolean }> = [];
  for (const [name, list] of Object.entries(ifaces)) for (const i of list ?? []) if (i.family === "IPv4" && !i.internal && isPrivate(i.address) && !i.address.startsWith("169.254.")) all.push({ address: i.address, virtual: likelyVirtual(name, i.mac) });
  const rank = (a: string) => (a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : 2);
  return all.sort((a, b) => Number(a.virtual) - Number(b.virtual) || rank(a.address) - rank(b.address))[0]?.address ?? null;
}

export function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 3;
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + quiet},${y + quiet}h1v1h-1z`;
  const size = n + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
