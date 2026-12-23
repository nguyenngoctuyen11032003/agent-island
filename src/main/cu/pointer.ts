/**
 * DẤU CHỈ VỊ TRÍ: vòng đời và chuyển động của cửa sổ nhỏ mang con trỏ riêng của trợ lý (cửa sổ Electron ở pointer-window.ts; hình học ở core/cu/pointer.ts).
 * Chỉ để người dùng NHÌN: mọi lời gọi trả ngay, không ai phải đợi hoạt ảnh, lỗi bị nuốt. Lúc nghỉ không có hẹn giờ nào chạy.
 */
import { displayAtPhys, glides, physicalToDip, placePointer, pointerRect, pointerSize, slideAt, slideMs, startSlide, type DisplayMap, type PointerPhase, type PointerVerb, type PointerView, type Pt, type Rect, type Slide } from "../../core/cu";

/** Xong việc: đứng thêm ngần này rồi mờ đi trong FADE_MS (khớp pointer.css). Đang trượt mà thao tác đã xảy ra: phần còn lại rút xuống HURRY_MS. */
export const REST_MS = 1200, FADE_MS = 240, HURRY_MS = 60;
/** Hẹn giờ của Windows có bước ~15,6 ms: xin 10 ms để không lỡ mất nửa số khung. */
const FRAME_MS = 10;

export interface PointerCue {
  phase: Exclude<PointerPhase, "off">; verb: PointerVerb;
  /** Tên nút/ô, ĐÃ làm sạch và che bí mật; "" = không có hoặc nhạy cảm. */
  name: string;
  /** Điểm sẽ chạm tới, pixel VẬT LÝ; null = tại con trỏ chuột. */
  at: Pt | null;
  /** Kéo thả: điểm thả (dùng khi phase = act). */
  to?: Pt;
  step?: { i: number; n: number };
}
export interface PointerPort {
  /** Có phiên: dựng sẵn cửa sổ (ẩn). */
  open(): void;
  show(c: PointerCue): void;
  /** Đang vẽ: tới điểm đầu của nét kế tiếp (pixel vật lý). */
  follow(p: Pt): void;
  /** Hết việc có vị trí: đứng thêm chút rồi mờ đi; `now` = mờ ngay. */
  rest(now?: boolean): void;
  /** Cài đặt vừa đổi. */
  refresh(): void;
  close(): void;
}

export interface PointerWin { bounds(r: Rect): void; show(): void; hide(): void; send(v: PointerView): void; destroy(): void; alive(): boolean }
export interface PointerEnv {
  enabled(): boolean;
  /** null = máy này không giấu được cửa sổ khỏi ảnh chụp: không vẽ gì. */
  create(size: { width: number; height: number }): PointerWin | null;
  displays(): DisplayMap[];
  /** Con trỏ chuột, DIP. */
  cursor(): Pt;
  look(): Pick<PointerView, "lang" | "scheme" | "motion" | "textScale"> & { /** Giảm chuyển động có hiệu lực. */ still: boolean };
  now(): number;
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

export function createPointerPort(env: PointerEnv): PointerPort {
  let opened = false, broken = false, visible = false;
  let win: PointerWin | null = null;
  let size = pointerSize(1);
  /** Vị trí đang vẽ (DIP) và màn hình chứa nó. */
  let at: Pt | null = null, home: DisplayMap | null = null;
  let slide: Slide | null = null, slideTimer: unknown = null, restTimer: unknown = null;
  let last: Rect | null = null;
  let phase: PointerPhase = "off", beat = 0;
  let view: PointerView = { phase: "off", verb: "move", name: "", right: true, below: true, hx: 0, hy: 0, beat: 0, lang: "vi", scheme: "dark", motion: "system", textScale: 1 };

  const stopTimer = (h: unknown): null => { if (h !== null) env.clearTimeout(h); return null; };
  /** Lỗi của cửa sổ không bao giờ được chạm tới việc đang làm: bỏ cửa sổ, lần sau dựng lại. */
  const safe = (f: () => void): void => { try { f(); } catch { drop(); } };

  function drop(): void {
    slideTimer = stopTimer(slideTimer); restTimer = stopTimer(restTimer);
    const w = win; win = null; visible = false; slide = null; last = null; phase = "off"; at = null; home = null;
    try { if (w?.alive()) w.destroy(); } catch { /* đang đóng */ }
  }
  function ensure(): PointerWin | null {
    if (win?.alive()) return win;
    if (win) drop();
    if (!opened || broken || !env.enabled()) return null;
    size = pointerSize(env.look().textScale);
    win = env.create(size);
    if (!win) broken = true;
    return win;
  }
  function put(p: Pt): void {
    at = p;
    const r = pointerRect(p, size);
    if (last && r.x === last.x && r.y === last.y && r.width === last.width && r.height === last.height) return;
    last = r; win?.bounds(r);
  }
  const tick = (): void => {
    slideTimer = null;
    safe(() => {
      if (!slide || !win?.alive()) { slide = null; return; }
      const p = slideAt(slide, env.now());
      put({ x: p.x, y: p.y });
      if (p.done) slide = null; else slideTimer = env.setTimeout(tick, FRAME_MS);
    });
  };
  function go(goal: Pt, to: DisplayMap | null, still: boolean, hurry: boolean): void {
    const same = slide && slide.to.x === goal.x && slide.to.y === goal.y;
    if (same && !hurry) return;
    const from = at ?? goal, now = env.now();
    let ms = slideMs(Math.hypot(goal.x - from.x, goal.y - from.y));
    if (hurry) ms = Math.min(ms, HURRY_MS, same ? Math.max(0, slide!.at + slide!.ms - now) : ms);
    slideTimer = stopTimer(slideTimer); slide = null;
    if (still || ms === 0 || !glides(home, to)) put(goal);
    else { slide = startSlide(from, goal, now, ms); slideTimer = env.setTimeout(tick, FRAME_MS); }
    home = to;
  }
  const inDip = (p: Pt, maps: readonly DisplayMap[]): DisplayMap | null => maps.find((m) => p.x >= m.dip.x && p.y >= m.dip.y && p.x < m.dip.x + m.dip.width && p.y < m.dip.y + m.dip.height) ?? maps[0] ?? null;

  function fade(): void {
    restTimer = stopTimer(restTimer);
    if (!visible || !win?.alive()) return;
    if (phase !== "off") { phase = "off"; win.send({ ...view, phase: "off" }); }
    restTimer = env.setTimeout(() => { restTimer = null; safe(() => { slideTimer = stopTimer(slideTimer); slide = null; visible = false; win?.hide(); }); }, FADE_MS);
  }

  return {
    open() { opened = true; broken = false; beat = 0; safe(() => { ensure(); }); },
    show(c) {
      safe(() => {
        const w = ensure();
        if (!w) return;
        restTimer = stopTimer(restTimer);
        const maps = env.displays(), { still, ...look } = env.look();
        const end = c.phase === "act" && c.to ? c.to : c.at;
        const goal = end ? physicalToDip(end, maps) : env.cursor(), to = end ? displayAtPhys(end, maps) : inDip(goal, maps);
        if (!to) return;
        const want = pointerSize(look.textScale);
        if (want.width !== size.width || want.height !== size.height) { size = want; if (at) put(at); }
        if (!at) { at = env.cursor(); home = inDip(at, maps); }
        const spot = placePointer(goal, to.dip, size);
        if (c.phase === "act") beat++;
        phase = c.phase;
        view = { ...look, phase, verb: c.verb, name: c.name, right: spot.right, below: spot.below, hx: size.width / 2, hy: size.height / 2, beat, ...(c.step ? { step: c.step } : {}) };
        w.send(view);
        // Kéo thả: đường trượt sang điểm thả là một phần của việc đang làm, không phải phần đuổi theo cho kịp.
        go(goal, to, still, c.phase === "act" && !c.to);
        if (!visible) { if (slide) put(at); visible = true; w.show(); }
      });
    },
    follow(p) { safe(() => { if (!visible || !win?.alive()) return; const maps = env.displays(); go(physicalToDip(p, maps), displayAtPhys(p, maps), env.look().still, false); }); },
    rest(now = false) {
      safe(() => {
        if (!visible || phase === "off") return;
        if (now || phase === "wait") { fade(); return; }
        if (restTimer === null) restTimer = env.setTimeout(() => { restTimer = null; safe(fade); }, REST_MS);
      });
    },
    refresh() { if (!env.enabled()) drop(); },
    close() { opened = false; drop(); },
  };
}
