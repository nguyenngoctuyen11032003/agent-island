import { DEFAULT_ORB_ANCHOR, parseAnchor, type OrbAnchor } from "../../core/orb-geometry";
import type { OrbReport } from "../../core/orb-report";
import type { OrbSide } from "../../core/orb-geometry";

/**
 * Cầu nối renderer → main cho cửa sổ orb (kênh `orb:*`, xem src/main/features/orb.ts). Mọi hàm an toàn khi chưa có cầu nối
 * (main chưa nối feature): trả thất bại, không ném lỗi — renderer tự rơi về orb vẽ trong cửa sổ lớn.
 */
type RawOrb = { invoke(name: string, ...a: unknown[]): Promise<unknown> };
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

const asSide = (v: unknown): OrbSide | undefined => (v === "left" || v === "right" ? v : undefined);

/** Phía có bong bóng phụ đề (chỉ khi chat): main báo sau enter/drop; renderer nghe để đặt Orb ở bên kia cửa sổ rộng. */
const sideSubs = new Set<(s: OrbSide | null) => void>();
export function onOrbSide(cb: (s: OrbSide | null) => void): () => void { sideSubs.add(cb); return () => { sideSubs.delete(cb); }; }
const emitSide = (s: OrbSide | null) => { for (const cb of Array.from(sideSubs)) { try { cb(s); } catch { /* người nghe lỗi không được làm hỏng cầu nối */ } } };

/** Thu cửa sổ về cỡ orb tại neo `a`; `chat`: rộng thêm để chứa bong bóng phụ đề. ok=false: không có cầu nối / main từ chối / quá hạn. */
export async function orbEnter(a: OrbAnchor, chat = false): Promise<{ ok: true; anchor: OrbAnchor; side?: OrbSide } | { ok: false }> {
  const b = raw();
  if (!b) return { ok: false };
  const r = rec(await (chat ? timeout(b.invoke("enter", a, { chat: true })) : timeout(b.invoke("enter", a))));
  if (!r || r.ok !== true) return { ok: false };
  const side = chat ? asSide(r.side) : undefined;
  return side ? { ok: true, anchor: parseAnchor(r.anchor), side } : { ok: true, anchor: parseAnchor(r.anchor) };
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
  if (r && r.ok === true && asSide(r.side)) emitSide(asSide(r.side)!);
  return r && r.ok === true ? parseAnchor(r.anchor) : null;
}
export function orbReport(r: OrbReport): void { try { void raw()?.invoke("report", r).catch(() => undefined); } catch { /* chưa nối */ } }
export const orbBridgeAvailable = (): boolean => raw() !== null;
