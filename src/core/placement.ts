/**
 * Vị trí island trên nhiều màn hình và nhiều DPI (Prompt 11.5). LÕI THUẦN: không import electron, không đọc đồng hồ.
 * Mọi tọa độ là DIP (điểm logic, đúng như `screen.getAllDisplays()` của Electron); `devicePx` là điểm vật lý tương đối với góc màn hình.
 *
 * Quy tắc chính:
 *  - Chọn màn hình: "primary" | "cursor" | id cố định. Id cố định bị rút → quay về màn chính và báo `fellBack`.
 *  - Cửa sổ island không bao giờ tràn sang màn hình khác (tràn qua màn khác DPI làm cửa sổ bị Windows co giãn, nhòe).
 *  - Căn trái/phải: cửa sổ ghi sát mép (cộng lề) và `contentAlign` cho renderer biết island nằm ở đầu/cuối cửa sổ.
 *  - Làm tròn theo điểm vật lý của TỪNG màn hình (125/150/175/250%…), tính trong hệ tọa độ cục bộ của màn hình đó
 *    nên đúng cả với màn đặt bên trái/trên (tọa độ âm) và màn hình mix DPI.
 */

export interface PlaceRect { x: number; y: number; width: number; height: number }
export type PlaceAlign = "center" | "left" | "right";
export type DisplayChoice = "primary" | "cursor" | number;

export interface PlaceDisplay {
  id: number;
  bounds: PlaceRect;
  workArea: PlaceRect;
  scaleFactor: number;
  internal: boolean;
  primary?: boolean;
}

export interface PlacementPrefs { align: PlaceAlign; offsetX: number; offsetY: number; avoidNotch: boolean }
export interface HotZoneSize { widthPx: number; heightPx: number }
export interface WindowSize {
  /** Cỡ mong muốn (DIP). Rộng bị kẹp theo màn hình. */
  width: number;
  /** Cao tối đa; thực tế = tới đáy vùng làm việc, trong [minHeight, height]. */
  height: number;
  minHeight: number;
}

export const PLACE_ALIGNS: readonly PlaceAlign[] = ["center", "left", "right"];
export const OFFSET_X_MAX = 600;
export const OFFSET_Y_MAX = 200;
/** Lề tới mép màn hình khi căn trái/phải. */
export const EDGE_MARGIN = 8;
/** Hạ thấp island để né webcam/notch (DIP). */
export const NOTCH_DROP = 28;
/** Lề dưới giữ lại khi tính chiều cao cửa sổ (khớp positionWindow cũ). */
export const BOTTOM_MARGIN = 16;
/** Bề rộng thân island ở trạng thái gọn (DIP), để đặt vùng nóng khi căn trái/phải. */
export const ISLAND_BODY_WIDTH = 360;
export const DEFAULT_WINDOW: WindowSize = { width: 660, height: 820, minHeight: 500 };
export const DEFAULT_HOT_ZONE: HotZoneSize = { widthPx: 320, heightPx: 6 };
export const DEFAULT_PREFS: PlacementPrefs = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false };

export interface PlaceInput {
  displays: readonly PlaceDisplay[];
  choice: DisplayChoice;
  /** Vị trí con trỏ (DIP) — cần cho choice = "cursor". */
  cursor?: { x: number; y: number };
  prefs: PlacementPrefs;
  window?: WindowSize;
  hotZone?: HotZoneSize;
  islandWidth?: number;
  /** Island đặt dưới phần vùng làm việc bị chiếm ở mép trên (thanh tác vụ đặt trên). Mac giữ false: island cố ý phủ lên menu bar/tai thỏ. */
  respectWorkAreaTop?: boolean;
}

export interface PlaceResult {
  displayId: number;
  /** true nếu màn hình người dùng chọn không còn (đã rút) và phải dùng màn chính. */
  fellBack: boolean;
  /** Bounds cửa sổ island (DIP, nguyên, đã làm tròn theo điểm vật lý). Đưa thẳng vào `win.setBounds`. */
  bounds: PlaceRect;
  /** Vùng nóng ở mép trên màn hình (DIP). */
  hotZone: PlaceRect;
  /** Island nằm đầu/giữa/cuối bên trong cửa sổ (cho renderer căn nội dung). */
  contentAlign: "start" | "center" | "end";
  /** Miền độ lệch ngang còn làm island nhúc nhích với màn hình + căn lề này (ngoài miền là bị kẹp). */
  offsetXRange: { min: number; max: number };
  /** Số DIP đã hạ vì né notch/webcam (0 nếu không áp dụng). */
  notchDrop: number;
  /** Kích thước/độ lệch theo điểm vật lý, tương đối góc trên-trái màn hình (đều là số nguyên). */
  devicePx: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

// ------------------------------------------------------------------ tiện ích số

const fin = (n: unknown, d: number): number => (typeof n === "number" && Number.isFinite(n) ? n : d);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const SNAP_EPS = 1e-6;
const SNAP_SEARCH = 6;

/** Hệ số tỷ lệ an toàn (≥ 0.5; NaN/0 → 1). */
export function safeScale(s: unknown): number {
  const n = fin(s, 1);
  return n >= 0.5 ? n : 1;
}

/**
 * Số nguyên DIP gần `v` nhất mà `x * scale` là số nguyên điểm vật lý (tìm trong ±SNAP_SEARCH DIP).
 * 100% → mọi số nguyên; 125% → bội của 4; 150% → bội của 2; 175% → bội của 4; 250% → bội của 2.
 * Không có (tỷ lệ lẻ kiểu 110%) → làm tròn thường (Windows sẽ tự làm tròn điểm vật lý).
 * `dir` ưu tiên khi hai ứng viên cách đều: "down" chọn nhỏ hơn.
 */
export function snapDip(v: number, scale: number, dir: "nearest" | "down" | "up" = "nearest"): number {
  const s = safeScale(scale);
  const base = Math.round(v);
  const ok = (c: number): boolean => { const p = c * s; return Math.abs(p - Math.round(p)) < SNAP_EPS; };
  if (dir === "down") { for (let k = 0; k <= SNAP_SEARCH; k++) if (ok(Math.floor(v) - k)) return Math.floor(v) - k; return base; }
  if (dir === "up") { for (let k = 0; k <= SNAP_SEARCH; k++) if (ok(Math.ceil(v) + k)) return Math.ceil(v) + k; return base; }
  for (let k = 0; k <= SNAP_SEARCH; k++) {
    if (ok(base - k)) return base - k;
    if (ok(base + k)) return base + k;
  }
  return base;
}

// ------------------------------------------------------------------ chọn màn hình

const rectDist2 = (r: PlaceRect, p: { x: number; y: number }): number => {
  const dx = p.x < r.x ? r.x - p.x : p.x > r.x + r.width ? p.x - (r.x + r.width) : 0;
  const dy = p.y < r.y ? r.y - p.y : p.y > r.y + r.height ? p.y - (r.y + r.height) : 0;
  return dx * dx + dy * dy;
};
const contains = (r: PlaceRect, p: { x: number; y: number }): boolean => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

export function primaryOf(displays: readonly PlaceDisplay[]): PlaceDisplay | null {
  if (!displays.length) return null;
  return displays.find((d) => d.primary) ?? displays.find((d) => contains(d.bounds, { x: 0, y: 0 })) ?? displays[0]!;
}

/** Màn hình gần điểm nhất (chứa điểm thì là màn đó). Hòa → màn chính, rồi id nhỏ hơn: kết quả không phụ thuộc thứ tự danh sách. */
export function nearestDisplay(displays: readonly PlaceDisplay[], p: { x: number; y: number }): PlaceDisplay | null {
  let best: PlaceDisplay | null = null;
  let bd = Infinity;
  for (const d of displays) {
    const dd = rectDist2(d.bounds, p);
    if (dd < bd || (dd === bd && best && ((d.primary && !best.primary) || (!!d.primary === !!best.primary && d.id < best.id)))) { best = d; bd = dd; }
  }
  return best;
}

/** Chọn màn hình theo lựa chọn người dùng. null chỉ khi không có màn hình nào. */
export function resolveDisplay(displays: readonly PlaceDisplay[], choice: DisplayChoice, cursor?: { x: number; y: number }): { display: PlaceDisplay; fellBack: boolean } | null {
  const primary = primaryOf(displays);
  if (!primary) return null;
  if (choice === "cursor") {
    const c = cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y) ? cursor : null;
    return { display: (c && nearestDisplay(displays, c)) || primary, fellBack: false };
  }
  if (typeof choice === "number") {
    const d = displays.find((x) => x.id === choice);
    return d ? { display: d, fellBack: false } : { display: primary, fellBack: true };
  }
  return { display: primary, fellBack: false };
}

// ------------------------------------------------------------------ kẹp tùy chọn

/** Kẹp giá trị về miền hợp lệ; giá trị lạ → mặc định. Dùng ở mọi biên (IPC, đọc config). */
export function normalizePrefs(raw: unknown): PlacementPrefs {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    align: (PLACE_ALIGNS as readonly unknown[]).includes(r.align) ? (r.align as PlaceAlign) : DEFAULT_PREFS.align,
    offsetX: Math.round(clamp(fin(r.offsetX, 0), -OFFSET_X_MAX, OFFSET_X_MAX)),
    offsetY: Math.round(clamp(fin(r.offsetY, 0), 0, OFFSET_Y_MAX)),
    avoidNotch: typeof r.avoidNotch === "boolean" ? r.avoidNotch : false,
  };
}

/** Né notch/webcam chỉ có nghĩa với màn hình tích hợp của laptop (webcam nằm trên màn đó) và island ở giữa; hoặc mép trên đã bị notch/menu bar chiếm >30 DIP. */
export function notchDropFor(d: PlaceDisplay, prefs: PlacementPrefs): number {
  if (!prefs.avoidNotch) return 0;
  const reserved = d.workArea.y - d.bounds.y > 30;
  if (reserved) return 0; // vùng làm việc đã bắt đầu dưới notch; island theo workArea ở nơi khác (Mac) — không hạ thêm
  return d.internal && prefs.align === "center" ? NOTCH_DROP : 0;
}

// ------------------------------------------------------------------ tính bounds

/** Bề dày phần mép trên bị hệ điều hành chiếm (taskbar đặt trên): workArea.y - bounds.y, kẹp vào [0, nửa màn hình]. A1-06. */
export function topInsetOf(d: PlaceDisplay): number {
  const v = d.workArea.y - d.bounds.y;
  return Number.isFinite(v) ? clamp(Math.round(v), 0, Math.floor(d.bounds.height / 2)) : 0;
}

/** Căn lề trong cài đặt → vị trí island trong cửa sổ (renderer dùng để đặt island đúng nơi đã chọn). A1-05. */
export function contentAlignOf(align: PlaceAlign): "start" | "center" | "end" {
  return align === "left" ? "start" : align === "right" ? "end" : "center";
}

export function computePlacement(input: PlaceInput): PlaceResult | null {
  const picked = resolveDisplay(input.displays, input.choice, input.cursor);
  if (!picked) return null;
  const d = picked.display;
  const prefs = normalizePrefs(input.prefs);
  const size = input.window ?? DEFAULT_WINDOW;
  const hz = input.hotZone ?? DEFAULT_HOT_ZONE;
  const body = clamp(fin(input.islandWidth, ISLAND_BODY_WIDTH), 40, size.width);
  const s = safeScale(d.scaleFactor);
  const b = d.bounds;
  const bw = Math.max(1, Math.floor(b.width)), bh = Math.max(1, Math.floor(b.height));

  // Rộng: không vượt màn hình; làm tròn xuống theo điểm vật lý để không tràn.
  const w = Math.max(1, Math.min(snapDip(Math.min(size.width, bw), s, "down"), bw));
  const drop = notchDropFor(d, prefs);
  const topInset = input.respectWorkAreaTop ? topInsetOf(d) : 0;
  const dy = clamp(Math.round(topInset + prefs.offsetY + drop), 0, bh - 1);
  const localY = Math.max(0, Math.min(snapDip(dy, s), snapDip(bh - 1, s, "down")));

  // Cao: tới đáy vùng làm việc (như positionWindow cũ), trong [minHeight, height], không vượt đáy màn hình.
  const workBottom = d.workArea.y + d.workArea.height - b.y;
  const room = Math.min(workBottom - localY - BOTTOM_MARGIN, bh - localY);
  const hWanted = Math.max(Math.min(size.minHeight, bh - localY), Math.min(size.height, room));
  const h = Math.max(1, Math.min(snapDip(hWanted, s, "down"), snapDip(bh - localY, s, "down")));

  // Ngang (tọa độ cục bộ của màn hình): ghi sát mép/giữa rồi cộng offsetX, kẹp trong màn hình.
  const margin = Math.min(EDGE_MARGIN, Math.max(0, Math.floor((bw - w) / 2)));
  const maxX = Math.max(0, snapDip(Math.max(0, bw - w), s, "down")); // cận phải cũng phải rơi đúng điểm vật lý
  // Windows, căn trái/phải: thanh tác vụ đặt dọc thì island đứng cạnh nó, không đè lên. Căn giữa vẫn theo cả màn hình.
  const side = input.respectWorkAreaTop === true && prefs.align !== "center";
  const waLeft = side ? clamp(d.workArea.x - b.x, 0, maxX) : 0;
  const waRight = side ? clamp(d.workArea.x + d.workArea.width - b.x, 0, bw) : bw;
  const minX = side ? Math.min(snapDip(waLeft, s, "up"), maxX) : 0;
  const hiX = side ? Math.max(minX, Math.min(maxX, snapDip(Math.max(0, waRight - w), s, "down"))) : maxX;
  const base = prefs.align === "left" ? waLeft + margin : prefs.align === "right" ? waRight - w - margin : (bw - w) / 2;
  const localX = clamp(snapDip(clamp(base + prefs.offsetX, minX, hiX), s), minX, hiX);
  const offsetXRange = {
    min: Math.round(clamp(minX - base, -OFFSET_X_MAX, 0)),
    max: Math.round(clamp(hiX - base, 0, OFFSET_X_MAX)),
  };

  const bounds: PlaceRect = { x: b.x + localX, y: b.y + localY, width: w, height: h };

  // Tâm island theo căn chỉnh (cho vùng nóng).
  const contentAlign = contentAlignOf(prefs.align);
  const cx = contentAlign === "start" ? bounds.x + body / 2 : contentAlign === "end" ? bounds.x + w - body / 2 : bounds.x + w / 2;
  const hw = Math.round(clamp(fin(hz.widthPx, DEFAULT_HOT_ZONE.widthPx), 40, bw));
  const hh = Math.round(clamp(fin(hz.heightPx, DEFAULT_HOT_ZONE.heightPx), 1, Math.min(40, bh)));
  const hx = Math.round(clamp(cx - hw / 2, b.x, b.x + bw - hw));
  const hotZone: PlaceRect = { x: hx, y: b.y + Math.min(topInset, bh - hh), width: hw, height: hh };

  return {
    displayId: d.id,
    fellBack: picked.fellBack,
    bounds,
    hotZone,
    contentAlign,
    offsetXRange,
    notchDrop: drop,
    devicePx: { x: Math.round(localX * s), y: Math.round(localY * s), width: Math.round(w * s), height: Math.round(h * s) },
    scaleFactor: s,
  };
}

export const sameRect = (a: PlaceRect, b: PlaceRect): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
