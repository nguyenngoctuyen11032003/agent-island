import type { FeatureContext } from "../ipc-registry";
import { boundOrb } from "../placement";
import { DEFAULT_ORB_REPORT, parseOrbReport, sameOrbReport, type OrbReport } from "../../core/orb-report";

/**
 * Feature "orb" (ux-smart-ui): cửa sổ island ở chế độ orb.
 * Kênh (renderer → main): enter(anchor?, { chat? }) → {ok, anchor, bounds} · leave() · drag-start() · drop() → {ok, anchor, bounds} · report(OrbReport).
 * Renderer điều phối (xem src/renderer/orb/useOrb.ts); main chỉ đổi cỡ/vị trí cửa sổ và bám con trỏ trong lúc kéo.
 * `report` là những điều chỉ renderer biết (đang ghim, đang nói chuyện trực tiếp...): lõi Island thông minh đăng ký `onOrbReport`.
 * Cần controller đã `bindOrb(...)` (index.ts, người tích hợp); chưa gắn → mọi kênh trả { ok: false, error: "unavailable" } và renderer tự rơi về orb vẽ trong cửa sổ lớn.
 */
const listeners = new Set<(r: OrbReport) => void>();
let last: OrbReport = { ...DEFAULT_ORB_REPORT };

/** Đăng ký nhận báo cáo từ renderer (gọi ngay một lần với báo cáo gần nhất). Trả hàm hủy. */
export function onOrbReport(cb: (r: OrbReport) => void): () => void {
  listeners.add(cb);
  try { cb(last); } catch { /* người nghe lỗi không được làm hỏng kênh */ }
  return () => { listeners.delete(cb); };
}
export const lastOrbReport = (): OrbReport => last;

export function register(f: FeatureContext): void {
  const unavailable = { ok: false, error: "unavailable" } as const;
  f.handle("orb:enter", (_e, anchor?: unknown, opts?: unknown) => {
    const c = boundOrb();
    // chat: cửa sổ rộng thêm để chứa bong bóng phụ đề (bóng trò chuyện với AI). Chỉ nhận đúng `true`.
    return c ? c.enter(anchor, { chat: !!opts && typeof opts === "object" && (opts as { chat?: unknown }).chat === true }) : unavailable;
  });
  f.handle("orb:leave", () => { const c = boundOrb(); return c ? c.leave() : unavailable; });
  f.handle("orb:drag-start", () => { const c = boundOrb(); return c ? c.dragStart() : unavailable; });
  f.handle("orb:drop", () => { const c = boundOrb(); return c ? c.drop() : unavailable; });
  f.handle("orb:report", (_e, raw: unknown) => {
    const r = parseOrbReport(raw);
    if (!r) return { ok: false, error: "bad-args" } as const;
    if (!sameOrbReport(r, last)) {
      last = r;
      for (const cb of Array.from(listeners)) { try { cb(r); } catch (e) { f.log(`[orb] người nghe báo cáo lỗi: ${(e as Error).message}`); } }
    }
    return { ok: true } as const;
  });
}
