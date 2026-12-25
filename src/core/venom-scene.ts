// Giao thức đảo → main → lớp phủ của hiệu ứng Venom, điều kiện bật và phép tính vùng phủ. Thuần.
import { nearest, type VenomBody, type VenomPoint, type VenomRect } from "./venom-geometry";

export const VENOM = { sense: 150, reach: 70, release: 110, seekExit: 170, halo: 170, nearIn: 400, nearOut: 460, farMs: 100, nearMs: 16, settleMs: 250, frameMs: 30, stillMs: 4000, parkMs: 500, restMs: 50 } as const;
export type VenomKind = "pill" | "orb";
/** Đảo gửi lên main. Toạ độ là px trong vùng nội dung của cửa sổ đảo. */
export interface VenomReport { kind: VenomKind; bodies: VenomBody[]; color: string; avoid: VenomRect[]; eligible: boolean }
/** Main gửi xuống lớp phủ. Toạ độ là px trong cửa sổ phủ. */
export interface VenomScene { kind: VenomKind; bodies: VenomBody[]; color: string; avoid: VenomRect[]; active: boolean }

const MAX_BODIES = 2, MAX_AVOID = 8, MAX_COORD = 100_000;
const COLOR_CHARS = /^[\w\s.,()%/#-]{0,64}$/;

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const coord = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_COORD;

function parseRect(v: unknown): VenomRect | null {
  if (!plain(v)) return null;
  const { x, y, w, h } = v;
  return coord(x) && coord(y) && coord(w) && coord(h) && w >= 0 && h >= 0 ? { x, y, w, h } : null;
}
function parseList<T>(v: unknown, max: number, one: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: T[] = [];
  for (const x of v) { const p = one(x); if (p === null) return null; out.push(p); }
  return out;
}
const parseBody = (v: unknown): VenomBody | null => {
  const rect = parseRect(v), r = plain(v) ? v.r : null;
  return rect && coord(r) && r >= 0 ? { ...rect, r } : null;
};

export function parseVenomReport(v: unknown): VenomReport | null {
  if (!plain(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== 5 || !["kind", "bodies", "color", "avoid", "eligible"].every((k) => k in v)) return null;
  const { kind, color, eligible } = v;
  if ((kind !== "pill" && kind !== "orb") || typeof eligible !== "boolean") return null;
  if (typeof color !== "string" || !COLOR_CHARS.test(color)) return null;
  const bodies = parseList(v.bodies, MAX_BODIES, parseBody), avoid = parseList(v.avoid, MAX_AVOID, parseRect);
  if (!bodies || !avoid) return null;
  return { kind, bodies, color, avoid, eligible: eligible && bodies.length > 0 };
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.5;
const sameRects = (a: readonly VenomRect[], b: readonly VenomRect[]) =>
  a.length === b.length && a.every((r, i) => { const s = b[i]!; return close(r.x, s.x) && close(r.y, s.y) && close(r.w, s.w) && close(r.h, s.h); });

export function sameVenomReport(a: VenomReport | null, b: VenomReport | null): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.color === b.color && a.eligible === b.eligible && sameRects(a.bodies, b.bodies)
    && a.bodies.every((x, i) => close(x.r, b.bodies[i]!.r)) && sameRects(a.avoid, b.avoid);
}

const rgb = (r: number, g: number, b: number) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;

/** Trả "rgb(r g b)" đục, hoặc null nếu không đọc được hay hoàn toàn trong suốt. */
export function opaqueColor(css: string): string | null {
  const s = css.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (hex) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join("") : hex[1]!;
    return rgb(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));
  }
  const fn = /^(rgba?|color)\(([^()]*)\)$/.exec(s);
  if (!fn) return null;
  const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
  const srgb = fn[1] === "color";
  if (srgb && parts.shift() !== "srgb") return null;
  const n = parts.map(Number);
  if (n.length < 3 || n.length > 4 || n.some((x) => !Number.isFinite(x))) return null;
  if (n.length === 4 && n[3]! <= 0) return null;
  const k = srgb ? 255 : 1;
  return rgb(n[0]! * k, n[1]! * k, n[2]! * k);
}

export interface VenomGate {
  on: boolean; mode: "pill" | "notice" | "expanded"; orbPhase: string;
  orbReason: "none" | "live" | "chat" | "assistant-unpinned" | "user" | "game" | "fullscreen" | "cu";
  flipping: boolean; dragging: boolean; reduced: boolean; saving: boolean; forcedColors: boolean; ghost: boolean; hidden: boolean; cuBusy: boolean;
}

export const venomKind = (g: Pick<VenomGate, "orbPhase">): VenomKind => (g.orbPhase === "off" ? "pill" : "orb");

export function venomEligible(g: VenomGate): boolean {
  if (!g.on || g.flipping || g.dragging || g.reduced || g.saving || g.forcedColors || g.ghost || g.hidden || g.cuBusy) return false;
  if (g.orbPhase === "off") return g.mode === "pill";
  return g.orbPhase === "orb" && g.orbReason !== "game" && g.orbReason !== "fullscreen" && g.orbReason !== "cu";
}

/** Hình bao các thân (toạ độ màn hình) nới `halo`, cắt gọn trong `display`. null nếu không có thân. */
export function overlayBounds(bodies: readonly VenomBody[], display: VenomRect, halo: number = VENOM.halo): VenomRect | null {
  if (!bodies.length) return null;
  const x0 = Math.max(display.x, Math.floor(Math.min(...bodies.map((b) => b.x)) - halo));
  const y0 = Math.max(display.y, Math.floor(Math.min(...bodies.map((b) => b.y)) - halo));
  const x1 = Math.min(display.x + display.w, Math.ceil(Math.max(...bodies.map((b) => b.x + b.w)) + halo));
  const y1 = Math.min(display.y + display.h, Math.ceil(Math.max(...bodies.map((b) => b.y + b.h)) + halo));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export function shift<T extends VenomRect>(r: T, dx: number, dy: number): T {
  return { ...r, x: r.x + dx, y: r.y + dy };
}

export function distToBodies(bodies: readonly VenomBody[], p: VenomPoint): number {
  let d = Infinity;
  for (const b of bodies) d = Math.min(d, nearest(b, p).dist);
  return d;
}
