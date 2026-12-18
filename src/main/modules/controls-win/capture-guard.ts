/**
 * CaptureGuard: giữ island "ẩn khỏi ảnh chụp/quay" (setContentProtection) trong suốt một phiên chụp/quay do chính ô
 * Điều khiển nhanh mở, rồi trả về giá trị cài đặt của người dùng. Lõi thuần: cửa sổ, đồng hồ và việc dò Snipping Tool
 * đều truyền vào, nên test được bằng đồng hồ giả.
 *
 * Vòng đời một phiên:
 *  1. begin(): bật bảo vệ NGAY (trước khi lớp phủ xuất hiện, nên không có khung nào lọt island).
 *  2. Dò `poll()` mỗi `intervalMs`: true = lớp phủ/thanh quay đang hiện. Thấy true ít nhất một lần rồi `idlePolls` lần
 *     false liên tiếp (người dùng chụp xong / huỷ / dừng quay) → kết thúc.
 *  3. Chưa từng thấy true sau `appearMs` (mở Snipping Tool thất bại / người dùng đóng ngay) → kết thúc.
 *  4. Quá `maxMs` → kết thúc (chặn mọi trường hợp treo: không bao giờ giữ bảo vệ mãi).
 *  poll() trả null (không đọc được) được coi như "chưa biết": không làm kết thúc sớm, chỉ chờ hạn chót.
 */
export interface GuardOptions {
  /** Bật/tắt bảo vệ cho cửa sổ island. `on=false` phải khôi phục theo cài đặt hideFromCapture của người dùng. */
  protect(on: boolean): void;
  poll(): Promise<boolean | null>;
  intervalMs?: number;
  /** Đợi lớp phủ xuất hiện tối đa bấy lâu (Snipping Tool khởi động nguội ~2,5 s). */
  appearMs?: number;
  /** Số lần dò "không hiện" liên tiếp để kết luận phiên đã xong (chống chớp khi chuyển lớp phủ → thanh quay). */
  idlePolls?: number;
  /** Hạn chót mặc định của một phiên. */
  maxMs?: number;
}

export interface CaptureGuard {
  /** Bắt đầu (hoặc gia hạn) một phiên. `maxMs` ghi đè hạn chót (quay phim lâu hơn chụp ảnh). */
  begin(maxMs?: number): void;
  /** Kết thúc ngay (lệnh mở Snipping Tool thất bại). */
  end(): void;
  active(): boolean;
  dispose(): void;
}

export const SHOT_MAX_MS = 10 * 60_000;
export const RECORD_MAX_MS = 4 * 60 * 60_000;

export function createCaptureGuard(o: GuardOptions): CaptureGuard {
  const intervalMs = o.intervalMs ?? 700, appearMs = o.appearMs ?? 12_000, idlePolls = o.idlePolls ?? 3, defaultMax = o.maxMs ?? SHOT_MAX_MS;
  let on = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startedAt = 0, deadline = 0, seen = false, idle = 0, gen = 0;

  const finish = () => {
    gen++;
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!on) return;
    on = false;
    try { o.protect(false); } catch { /* cửa sổ đã đóng */ }
  };
  const loop = (g: number) => {
    timer = setTimeout(async () => {
      if (g !== gen) return;
      let r: boolean | null = null;
      try { r = await o.poll(); } catch { r = null; }
      if (g !== gen) return;
      const now = Date.now();
      if (r === true) { seen = true; idle = 0; }
      else if (r === false && seen) idle++;
      if (now >= deadline || (seen && idle >= idlePolls) || (!seen && now - startedAt >= appearMs)) return finish();
      loop(g);
    }, intervalMs);
  };

  return {
    begin(maxMs = defaultMax) {
      const now = Date.now();
      startedAt = now; deadline = now + maxMs; seen = false; idle = 0;
      if (timer) clearTimeout(timer);
      gen++;
      if (!on) { on = true; try { o.protect(true); } catch { /* cửa sổ đã đóng */ } }
      loop(gen);
    },
    end: finish,
    active: () => on,
    dispose: finish,
  };
}
