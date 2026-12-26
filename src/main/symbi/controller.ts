// Vòng đời thú cưng trên màn hình thật: đọc chuột, cho "não" bước, dời cửa sổ nhỏ theo thân và gửi khung cho lớp phủ. Không dính Electron.
import { atPointer, createSymbiBrain, type Box, type SymbiBrain } from "../../core/symbi/brain";
import { PET_SAYS } from "../../core/symbi/types";
import type { SymbiEnergy, SymbiFrame, SymbiKind, SymbiSettings, SymbiSound } from "../../core/symbi/types";
import type { SymbiSignal } from "./input";

export interface SymbiLook { kind: SymbiKind; energy: SymbiEnergy; tendrils: number; scale: number; sound: SymbiSound; /** lời trong bong bóng khi kêu */ say: string; /** con trỏ Windows đang bị giấu */ hide: boolean }
/** khung gửi cho lớp phủ: thêm góc trên trái của cửa sổ; ride: gửi hình về để vẽ bằng con trỏ; live: đang chạy đủ nhịp, lớp phủ gọi beat() mỗi khung màn hình */
export type SymbiShot = SymbiFrame & { wx: number; wy: number; live: boolean; ride: boolean };
export interface SymbiWin { bounds(b: Box): void; look(l: SymbiLook): void; frame(f: SymbiShot): void; /** vẽ bằng con trỏ thì cửa sổ trong suốt hẳn, không thành hai con */
  ride(on: boolean): void; show(): void; hide(): void; destroy(): void; alive(): boolean }
/** con trỏ Windows: để nguyên; giấu, thú cưng còn ở xa; giấu, thú cưng đã đứng vào chỗ đó */
export type SymbiCover = "off" | "away" | "here";
export interface SymbiEnv {
  open(size: number): SymbiWin | null;
  cursor(): { x: number; y: number };
  /** màn hình chứa điểm này */
  display(p: { x: number; y: number }): Box;
  /** đang phải ẩn: máy khóa, toàn màn hình, trợ lý đang điều khiển máy */
  blocked(): boolean;
  calm(): boolean;
  lang(): "vi" | "en";
  /** có hình thú cưng trên màn hình thì mới được giấu con trỏ */
  cover(c: SymbiCover): void;
  /** thôi vẽ thú cưng bằng con trỏ */
  unride(): void;
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
}
export interface SymbiController { apply(s: SymbiSettings): void; signal(s: SymbiSignal): void; /** một khung màn hình vừa trôi qua ở lớp phủ */ beat(): void; refresh(): void; dispose(): void; readonly running: boolean; /** đang vẽ bằng con trỏ */ readonly riding: boolean }

/** cạnh cửa sổ ở cỡ 100%: đủ cho xúc tu vươn hết tầm */
export const WINDOW = 300;
/** nhịp hỏi chuột khi thú cưng đang nghỉ: đủ nhanh để cử động đầu tiên không thấy trễ */
/** đang chạy đủ nhịp thì lớp phủ gọi beat() theo màn hình (hẹn giờ của Windows nhảy từng ~15,6 ms nên hụt khung); hẹn giờ chỉ là lưới đỡ.
 * Nhịp đó thỉnh thoảng ngừng nửa giây: mất nhịp thì hẹn thật ngắn rồi tự canh, tới khi có nhịp lại */
const BEAT_LOST = 20, SPIN = 2, FRAME = 14;
const REST_POLL = 48, DEEP_POLL = 110;

export function createSymbiController(env: SymbiEnv): SymbiController {
  let set: SymbiSettings | null = null, brain: SymbiBrain | null = null, win: SymbiWin | null = null, size = WINDOW;
  let timer: unknown = null, drawn = 0, at: Box | null = null, hidden = false, leaving = false, beating = false, covered: SymbiCover = "off", above = false, riding = false;

  const scaleOf = (s: SymbiSettings) => s.size / 100;
  const options = (s: SymbiSettings) => ({ scale: scaleOf(s), sleepSec: s.sleepSec, mode: s.mode, calm: env.calm(), kind: s.kind, solo: s.hideCursor, tether: above });
  const look = (s: SymbiSettings): SymbiLook => ({ kind: s.kind, energy: s.energy, tendrils: s.tendrils, scale: scaleOf(s), sound: s.sound, say: PET_SAYS[s.kind][env.lang()], hide: s.hideCursor });
  const stop = () => { if (timer !== null) env.clearTimer(timer); timer = null; };
  const arm = (ms: number) => { stop(); timer = env.setTimer(() => tick(), ms); };

  const cover = (c: SymbiCover) => { if (c !== covered) { covered = c; env.cover(c); } };
  const ride = (on: boolean) => { if (on === riding) return; riding = on; if (win?.alive()) win.ride(on); if (!on) env.unride(); };

  function close(): void { ride(false); cover("off"); stop(); if (win?.alive()) win.destroy(); win = null; brain = null; at = null; hidden = false; leaving = false; }

  function open(s: SymbiSettings): boolean {
    size = Math.round((WINDOW * scaleOf(s)) / 2) * 2;
    win = env.open(size);
    if (!win) return false;
    brain = createSymbiBrain(options(s)); at = null; hidden = false; leaving = false;
    win.look(look(s));
    const p = env.cursor(), t = env.now();
    brain.room(env.display(p)); brain.pointer(p.x, p.y, t);
    drawn = t - 16; draw(t); win.show();
    return true;
  }

  function draw(t: number): void {
    const f = brain!.step((t - drawn) / 1000);
    drawn = t;
    const x = Math.round(f.x - size / 2), y = Math.round(f.y - size * 0.52);
    if (!at || at.x !== x || at.y !== y || at.width !== size) { at = { x, y, width: size, height: size }; win!.bounds(at); }
    ride(above && !leaving && !!set && set.mode === "follow" && Math.hypot(f.x - f.cx, f.y - f.cy) < 100 * scaleOf(set));
    win!.frame({ ...f, wx: x, wy: y, live: brain!.pace() === 16, ride: riding });
    cover(!set?.hideCursor || leaving ? "off" : atPointer(f, scaleOf(set)) ? "here" : "away");
  }

  function tick(byBeat = false): void {
    timer = null; beating = byBeat;
    if (!brain || !win || !set) return;
    // trang vẽ chết (hết bộ nhớ…): mở lại từ đầu
    if (!win.alive()) { const s = set; close(); if (s.pet) { set = s; arm2(s); } return; }
    if (env.blocked() && !leaving) { if (!hidden) { hidden = true; ride(false); cover("off"); win.frame({ ...brain.frame, life: 0, hits: [], wx: at?.x ?? 0, wy: at?.y ?? 0, live: false, ride: false }); win.hide(); } return; } // khung chót để tiếng đang kêu tắt theo
    const t = env.now();
    if (!byBeat && at && brain.pace() === 16 && t - drawn < FRAME) { arm(SPIN); return; }
    const p = env.cursor();
    brain.room(env.display(p)); brain.pointer(p.x, p.y, t);
    const pace = brain.pace();
    if (pace > 0 && t - drawn >= pace - 4) draw(t);
    if (leaving && brain.frame.life <= 0) { close(); return; }
    const next = brain.pace();
    // trừ thời gian đã dùng để giữ đều nhịp
    arm(next === 0 ? DEEP_POLL : next === 16 ? (beating ? BEAT_LOST : SPIN) : next <= 33 ? Math.max(4, next - (env.now() - t)) : Math.min(next, REST_POLL));
  }
  const arm2 = (s: SymbiSettings) => { if (open(s)) arm(16); };

  return {
    get running() { return brain !== null; },
    get riding() { return riding; },
    apply(s) {
      const old = set; set = s;
      if (!s.pet) { if (brain && !leaving) { if (hidden) { close(); return; } leaving = true; ride(false); cover("off"); brain.alive(false); arm(0); } return; }
      if (brain && old && old.size !== s.size) {
        // cửa sổ đổi cỡ tại chỗ: thú cưng không phải tan ra dựng lại
        size = Math.round((WINDOW * scaleOf(s)) / 2) * 2; at = null;
      }
      if (!brain || !win) { arm2(s); return; }
      if (leaving) { leaving = false; brain.alive(true); }
      brain.options(options(s)); win.look(look(s)); arm(0);
    },
    signal(s) {
      if (s.kind === "above") { above = s.on; if (brain && set) { brain.options(options(set)); if (!hidden) arm(0); } return; }
      if (!brain) return;
      // đang ẩn vẫn phải nhận trạng thái (hình con trỏ, nhả nút): tiến trình phụ chỉ báo khi có thay đổi
      if (s.kind === "shape") brain.shape(s.shape);
      else if (s.kind === "button" && (!hidden || !s.down)) brain.button(s.button, s.down);
      else if (hidden) return;
      else if (s.kind === "wheel") brain.wheel(s.notches);
      else if (s.kind === "volume") brain.volume();
      else return;
      if (!hidden && brain.pace() === 16) arm(0);
    },
    beat() { if (brain && win && !hidden && timer !== null && brain.pace() === 16 && env.now() - drawn >= 11) { stop(); tick(true); } },
    refresh() {
      if (!brain || !win || !set) return;
      if (env.blocked()) { arm(0); return; }
      if (hidden) { hidden = false; at = null; drawn = env.now() - 16; win.show(); }
      brain.options(options(set)); win.look(look(set)); arm(0);
    },
    dispose() { set = null; close(); },
  };
}
