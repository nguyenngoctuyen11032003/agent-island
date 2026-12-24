/**
 * Máy trạng thái chuyển island ⇄ orb (THUẦN, có test). Renderer điều phối vì chỉ nó biết khi nào hoạt ảnh FLIP xong và khi nào
 * được đổi cỡ cửa sổ (đổi cỡ cửa sổ trong suốt trên Windows có thể nháy: phải làm lúc không có gì nhìn thấy HOẶC lúc cái nhìn thấy
 * nằm đúng chỗ sẽ nhìn thấy sau khi đổi cỡ).
 *
 *   off → shrink (island FLIP co về đĩa tròn cỡ orb) → [fadeout: đĩa mờ đi, chỉ khi KHÔNG liền mạch] → entering (gọi main: cửa sổ thu về
 *   cỡ orb) → orb (Orb hiện, đĩa mờ chéo) → leaving (Orb mờ đi, đĩa hiện lại nếu liền mạch) → restoring (gọi main: cửa sổ về cỡ island)
 *   → grow (đĩa FLIP bung ra) → off.
 *
 * "Liền mạch" (seamless): orb nằm đúng chỗ viên thuốc (neo mặc định giữa-trên, island căn giữa) nên đĩa đã đứng sẵn ở chỗ orb sẽ hiện ra
 * trong cửa sổ mới; đổi cỡ cửa sổ khi đĩa còn hiện, không có khoảng trống. Orb ở chỗ khác: đĩa mờ đi trước khi đổi cỡ, Orb hiện sau.
 * Bị đổi ý giữa chừng: các bước chưa động tới cửa sổ quay về off ngay; bước đang gọi main thì đợi xong rồi đi tiếp theo hướng mới.
 */
export type OrbPhase = "off" | "shrink" | "fadeout" | "entering" | "orb" | "leaving" | "restoring" | "grow";
export type OrbWant = "normal" | "orb";

export interface PhaseState {
  phase: OrbPhase;
  want: OrbWant;
  /** Cửa sổ đã thu về cỡ orb thật (false: orb vẽ ngay trong cửa sổ lớn). */
  windowed: boolean;
  /** Chuyển liền mạch (xem trên), chốt lúc bắt đầu chuyển. */
  seamless: boolean;
}
export type PhaseEvent =
  | { type: "want"; want: OrbWant; seamless?: boolean }
  | { type: "timer" }
  | { type: "window-done"; ok: boolean };

export const initialPhase: PhaseState = { phase: "off", want: "normal", windowed: false, seamless: false };

/** Thời lượng (ms) mỗi bước có hẹn giờ. `shrink` = --ai-dur-slow (khớp chuyển tiếp dịch dọc của khung). */
export const PHASE_MS = { shrink: 380, fadeout: 110, leaving: 140, grow: 320 } as const;
/**
 * Không liền mạch (Orb ở chỗ khác island, hoặc bóng trò chuyện): đĩa đằng nào cũng mờ đi trước khi cửa sổ đổi cỡ, nên khung MỜ NGAY trong lúc co
 * (phaseView: shrink đã `frameGone`) và bước co chỉ dài bằng nhịp mờ; bước `fadeout` không còn gì để chờ. Nhấn phím tắt tới lúc Orb hiện: ~150 ms thay vì ~490 ms.
 */
export const PHASE_MS_APART = { shrink: 150, fadeout: 0 } as const;
/** Giảm chuyển động: không FLIP; mờ vào/ra vẫn có 120 ms (chỉ opacity) để không nháy khi cửa sổ đổi cỡ. */
export const PHASE_MS_REDUCED = { shrink: 0, fadeout: 120, leaving: 120, grow: 0 } as const;
export function phaseMs(p: OrbPhase, reduced: boolean, seamless = true): number {
  if (!reduced && !seamless && (p === "shrink" || p === "fadeout")) return PHASE_MS_APART[p];
  const t = reduced ? PHASE_MS_REDUCED : PHASE_MS;
  return p === "shrink" || p === "fadeout" || p === "leaving" || p === "grow" ? t[p] : 0;
}

export const isTimedPhase = (p: OrbPhase) => p === "shrink" || p === "fadeout" || p === "leaving" || p === "grow";
/** Bước phải gọi main (đợi `window-done`). */
export const isWindowPhase = (p: OrbPhase) => p === "entering" || p === "restoring";

export function phaseReduce(s: PhaseState, e: PhaseEvent): PhaseState {
  if (e.type === "want") {
    const seamless = e.seamless === true;
    if (s.want === e.want) return s;
    const n = { ...s, want: e.want };
    if (e.want === "orb") {
      if (s.phase === "off" || s.phase === "grow") return { ...n, phase: "shrink", seamless };
      if (s.phase === "leaving") return { ...n, phase: "orb" };
      return n;
    }
    // muốn bình thường
    if (s.phase === "shrink" || s.phase === "fadeout") return { ...n, phase: "off" };
    if (s.phase === "orb") return { ...n, phase: "leaving" };
    return n;
  }
  if (e.type === "timer") {
    switch (s.phase) {
      case "shrink": return s.want === "orb" ? { ...s, phase: s.seamless ? "entering" : "fadeout" } : { ...s, phase: "off" };
      case "fadeout": return s.want === "orb" ? { ...s, phase: "entering" } : { ...s, phase: "off" };
      case "leaving": return { ...s, phase: "restoring" };
      case "grow": return s.want === "orb" ? { ...s, phase: "shrink" } : { ...s, phase: "off" };
      default: return s;
    }
  }
  // window-done
  if (s.phase === "entering") {
    if (!e.ok) return s.want === "orb" ? { ...s, phase: "orb", windowed: false } : { ...s, phase: "grow", windowed: false };
    return s.want === "orb" ? { ...s, phase: "orb", windowed: true } : { ...s, phase: "leaving", windowed: true };
  }
  if (s.phase === "restoring") return { ...s, phase: "grow", windowed: false };
  return s;
}

/** Cái gì hiển thị ở mỗi bước. */
export interface PhaseView {
  /** Khung island thu về đĩa tròn cỡ orb (FLIP). */
  disc: boolean;
  /** Đĩa/khung island ẩn đi (opacity 0). */
  frameGone: boolean;
  /** Orb có mặt trong cây (kể cả đang mờ). */
  orbMounted: boolean;
  /** Orb hiện rõ (opacity 1); false = đang mờ vào/ra. */
  orbShown: boolean;
  /** Cửa sổ ở cỡ orb. */
  windowed: boolean;
}
export function phaseView(s: PhaseState): PhaseView {
  const w = s.windowed;
  switch (s.phase) {
    case "off": return { disc: false, frameGone: false, orbMounted: false, orbShown: false, windowed: false };
    case "shrink": return { disc: true, frameGone: !s.seamless, orbMounted: false, orbShown: false, windowed: false };
    case "fadeout": return { disc: true, frameGone: true, orbMounted: false, orbShown: false, windowed: false };
    case "entering": return { disc: true, frameGone: !s.seamless, orbMounted: false, orbShown: false, windowed: false };
    case "orb": return { disc: true, frameGone: true, orbMounted: true, orbShown: true, windowed: w };
    case "leaving": return { disc: true, frameGone: !s.seamless, orbMounted: true, orbShown: false, windowed: w };
    case "restoring": return { disc: true, frameGone: !s.seamless, orbMounted: false, orbShown: false, windowed: w };
    case "grow": return { disc: false, frameGone: false, orbMounted: false, orbShown: false, windowed: false };
  }
}
