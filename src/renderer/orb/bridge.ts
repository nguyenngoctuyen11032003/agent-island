import { DEFAULT_ORB_ANCHOR, parseAnchor, type OrbAnchor } from "../../core/orb-geometry";
import type { OrbReport } from "../../core/orb-report";
import { ORB_CHAT_W, type OrbRoom, type OrbSide } from "../../core/orb-geometry";

/**
 * Cầu nối renderer → main cho cửa sổ orb (kênh `orb:*`, xem src/main/features/orb.ts). Mọi hàm an toàn khi chưa có cầu nối
 * (main chưa nối feature): trả thất bại, không ném lỗi — renderer tự rơi về orb vẽ trong cửa sổ lớn.
 */
type RawOrb = { invoke(name: string, ...a: unknown[]): Promise<unknown>; on?(event: string, cb: (data: unknown) => void): () => void };
const raw = (): RawOrb | null => ((window as unknown as { island?: { orb?: RawOrb } }).island?.orb) ?? null;

const TIMEOUT_MS = 1500;
function timeout<T>(p: Promise<T>, ms = TIMEOUT_MS): Promise<T | null> {
  return new Promise((res) => {
    const t = setTimeout(() => res(null), ms);
    p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); });
  });
}
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);

export const ANCHOR_KEY = "ai-orb-anchor";
export function loadAnchor(): OrbAnchor {
  try { const s = localStorage.getItem(ANCHOR_KEY); return s ? parseAnchor(JSON.parse(s)) : { ...DEFAULT_ORB_ANCHOR }; } catch { return { ...DEFAULT_ORB_ANCHOR }; }
}
export function saveAnchor(a: OrbAnchor): void { try { localStorage.setItem(ANCHOR_KEY, JSON.stringify(parseAnchor(a))); } catch { /* không lưu được: lần sau về mặc định */ } }

/** Chỗ của khung chữ quanh quả cầu: phía dưới/trên, và khoảng nhìn thấy được hai bên. */
export interface OrbSpot { side: OrbSide; room: OrbRoom }
export const DEFAULT_SPOT: OrbSpot = { side: "below", room: { left: ORB_CHAT_W / 2, right: ORB_CHAT_W / 2 } };
function asSpot(r: Record<string, unknown>): OrbSpot | undefined {
  if (r.side !== "below" && r.side !== "above") return undefined;
  const m = rec(r.room), n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(ORB_CHAT_W / 2, Math.max(0, v)) : ORB_CHAT_W / 2);
  return { side: r.side, room: { left: n(m?.left), right: n(m?.right) } };
}

/** Chỗ của khung chữ (chỉ khi chat): main đẩy sang đúng lúc cửa sổ đứng yên ở chỗ mới (trượt vào cạnh xong, đổi màn hình). */
export function onOrbSpot(cb: (s: OrbSpot) => void): () => void {
  return raw()?.on?.("spot", (d) => { const r = rec(d), s = r ? asSpot(r) : undefined; if (s) cb(s); }) ?? (() => undefined);
}

/**
 * Đợi renderer THẬT SỰ nhận cỡ cửa sổ mới. Lời đáp IPC của main (đã setBounds) và sự kiện đổi cỡ khung nhìn đi hai đường khác nhau: lời đáp tới trước thì
 * trong một hai khung hình giao diện còn dàn theo cỡ cũ bên trong cửa sổ đã đổi cỡ (Orb/viên thuốc lệch chỗ rồi nhảy về). `ok()` đúng (hoặc quá `maxMs`)
 * thì chờ thêm một khung hình cho bố cục mới được vẽ rồi mới xong.
 */
export function viewportSettled(ok: () => boolean, maxMs = 260): Promise<void> {
  return new Promise((res) => {
    if (typeof window === "undefined") { res(); return; }
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(cap);
      window.removeEventListener("resize", check);
      // rAF không chạy khi cửa sổ bị ẩn: hẹn giờ dự phòng.
      let done = false;
      const end = () => { if (!done) { done = true; res(); } };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(end);
      setTimeout(end, 60);
    };
    const check = () => { let v = true; try { v = ok(); } catch { /* coi như xong */ } if (v) finish(); };
    const cap = setTimeout(finish, maxMs);
    window.addEventListener("resize", check);
    check();
  });
}
/** Khung nhìn đã ở cỡ `s` (lệch ≤ 2 px do làm tròn DPI). */
export const viewportIs = (s: { w: number; h: number }): boolean => Math.abs(window.innerWidth - s.w) <= 2 && Math.abs(window.innerHeight - s.h) <= 2;

/** Thu cửa sổ về cỡ orb tại neo `a`; `chat`: rộng thêm để chứa bong bóng phụ đề. ok=false: không có cầu nối / main từ chối / quá hạn. `size`: cỡ cửa sổ main vừa đặt. */
export async function orbEnter(a: OrbAnchor, chat = false): Promise<{ ok: true; anchor: OrbAnchor; spot?: OrbSpot; size?: { w: number; h: number } } | { ok: false }> {
  const b = raw();
  if (!b) return { ok: false };
  const r = rec(await (chat ? timeout(b.invoke("enter", a, { chat: true })) : timeout(b.invoke("enter", a))));
  if (!r || r.ok !== true) return { ok: false };
  const spot = chat ? asSpot(r) : undefined;
  const bd = rec(r.bounds), fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
  const out: { ok: true; anchor: OrbAnchor; spot?: OrbSpot; size?: { w: number; h: number } } = { ok: true, anchor: parseAnchor(r.anchor) };
  if (spot) out.spot = spot;
  if (bd && fin(bd.width) && fin(bd.height)) out.size = { w: bd.width, h: bd.height };
  return out;
}
export async function orbLeave(): Promise<boolean> {
  const b = raw();
  if (!b) return true;
  const r = rec(await timeout(b.invoke("leave")));
  return !r || r.ok !== false;
}
export async function orbDragStart(): Promise<boolean> {
  const b = raw();
  if (!b) return false;
  const r = rec(await timeout(b.invoke("drag-start")));
  return !!r && r.ok === true;
}
/** Thả: main trượt vào cạnh/góc gần nhất và trả neo mới (để nhớ vị trí). */
export async function orbDrop(): Promise<OrbAnchor | null> {
  const b = raw();
  if (!b) return null;
  const r = rec(await timeout(b.invoke("drop")));
  return r && r.ok === true ? parseAnchor(r.anchor) : null;
}
export function orbReport(r: OrbReport): void { try { void raw()?.invoke("report", r).catch(() => undefined); } catch { /* chưa nối */ } }
export const orbBridgeAvailable = (): boolean => raw() !== null;
