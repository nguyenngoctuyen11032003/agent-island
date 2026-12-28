// Vòng đời thú cưng trên màn hình thật: đọc chuột, cho "não" bước, trả khung cho lớp phủ. Không dính Electron.
// Cửa sổ nhỏ đi theo thân, nhưng chỉ dời đúng lúc lớp phủ vừa vẽ xong khung của chỗ đó (place), nên vị trí và nét vẽ lên màn hình cùng một khung.
import { createSymbiBrain, type Box, type SymbiBrain } from "../../core/symbi/brain";
import { createShade } from "../../core/symbi/shade";
import { PET_SAYS, petAsCursor, petScale } from "../../core/symbi/types";
import type { SymbiEnergy, SymbiFrame, SymbiKind, SymbiSettings, SymbiSound } from "../../core/symbi/types";
import type { SymbiSignal } from "./input";

export interface SymbiLook { kind: SymbiKind; energy: SymbiEnergy; tendrils: number; sound: SymbiSound; /** lời trong bong bóng khi kêu */ say: string }
/** khung gửi cho lớp phủ: thêm góc trên trái của cửa sổ; live: đang chạy đủ nhịp, lớp phủ gọi beat() mỗi khung màn hình;
 *  hz: tần số quét của màn hình đang đứng */
export type SymbiShot = SymbiFrame & { wx: number; wy: number; /** cạnh cửa sổ (DIP): lúc đổi cỡ thì rộng hơn thân, canvas phải theo cạnh này chứ không theo cỡ thân */ side: number; live: boolean; hz: number; /** cỡ thân lúc này (1 = 100%), trượt êm khi đổi cỡ */ scale: number };
/** một màn hình: vùng của nó, tần số quét, số điểm ảnh thật trên một DIP */
export type SymbiScreen = Box & { hz?: number; k?: number };
export interface SymbiWin { bounds(b: Box): void; look(l: SymbiLook): void; frame(f: SymbiShot): void; /** vừa bấm chuột: lớp phủ đánh thức loa ngay, tiếng vỗ đợi khung bàn chân vỗ */ press(): void; /** giành lại chỗ trên cùng */ raise(): void; show(): void; hide(): void; destroy(): void; alive(): boolean }
export interface SymbiEnv {
  open(at: Box): SymbiWin | null;
  cursor(): { x: number; y: number };
  /** màn hình chứa điểm này */
  display(p: { x: number; y: number }): SymbiScreen;
  /** đang phải ẩn: máy khóa, toàn màn hình, trợ lý đang điều khiển máy */
  blocked(): boolean;
  calm(): boolean;
  lang(): "vi" | "en";
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
}
export interface SymbiController { apply(s: SymbiSettings): void; signal(s: SymbiSignal): void; /** Một nhịp màn hình ở lớp phủ, kèm dấu giờ (ms) của nhịp đó: trả khung để vẽ ở nhịp kế tiếp. null = chưa tới lúc */ beat(stamp?: number): SymbiShot | null; /** lớp phủ vừa vẽ khung có góc cửa sổ ở (x, y): giờ mới được dời cửa sổ tới đó */ place(x: number, y: number): void; refresh(): void; dispose(): void; readonly running: boolean }

/** Đang chạy đủ nhịp thì lớp phủ gọi beat() theo màn hình (hẹn giờ của Windows nhảy từng ~15,6 ms nên hụt khung); hẹn giờ chỉ là lưới đỡ.
 * Nhịp đó thỉnh thoảng ngừng nửa giây: mất nhịp thì hẹn thật ngắn rồi tự canh, tới khi có nhịp lại. */
const BEAT_LOST = 60, SPIN = 2, FRAME = 14;
/** gửi liền chừng này khung bằng hẹn giờ mà lớp phủ không hồi âm thì nó đang nghẹt: chỉ gửi thưa thế này (ms), gửi nữa là khung chất đống và trang đứng hẳn */
const UNHEARD = 3, HOLD = 250;
/** cạnh cửa sổ ở cỡ 100%: đủ cho xúc tu vươn hết tầm */
export const WINDOW = 300;
/** nhịp hỏi chuột khi thú cưng đang nghỉ: đủ nhanh để cử động đầu tiên không thấy trễ */
const REST_POLL = 48, DEEP_POLL = 110, /** thú cưng làm con trỏ: chuột vừa nhúc nhích là phải đi ngay */ CURSOR_POLL = 16;
/** tiến trình phụ báo chuột vừa nhúc nhích: hỏi dày chừng này ms, lỡ tin tới trước khi Windows kịp dời con trỏ */
const STIRRED = 200;
/** khung trễ tới mấy cũng chỉ bước chừng này (giây): thà chậm lại một chút còn hơn phóng đi */
const LONGEST = 0.13;
/** Góc cửa sổ chỉ nằm ở điểm chẵn cả DIP lẫn điểm ảnh thật (125%: mỗi 4 DIP): Windows khỏi làm tròn, cửa sổ khỏi dao động ±1 điểm, hình khỏi rung. */
const grid = (k: number): number => { for (let n = 1; n <= 8; n++) if (Math.abs(n * k - Math.round(n * k)) < 1e-3) return n; return 1; };
/** giây để đổi cỡ */
const RESIZE = 0.25;

export function createSymbiController(env: SymbiEnv): SymbiController {
  let set: SymbiSettings | null = null, brain: SymbiBrain | null = null, win: SymbiWin | null = null;
  /** at: chỗ cửa sổ đang đứng; stamp: dấu giờ của nhịp trước, null khi khung vừa rồi do hẹn giờ vẽ */
  let timer: unknown = null, drawn = 0, at: Box | null = null, /** chỗ của vài khung vừa gửi, đợi lớp phủ vẽ xong khung nào thì dời tới chỗ khung đó */ sent: Box[] = [], stamp: number | null = null, hidden = false, leaving = false, beating = false, /** thú cưng đang né cửa sổ hệ thống mà lớp phủ không vẽ đè được */ away = false;
  const shade = createShade(); let unheard = 0, stirred = -Infinity;
  let scale = 1, grow: { from: number; to: number; t: number } | null = null;

  const options = (s: SymbiSettings) => ({ scale, sleepSec: s.sleepSec, mode: s.mode, calm: env.calm(), kind: s.kind, asCursor: petAsCursor(s) });
  const look = (s: SymbiSettings): SymbiLook => ({ kind: s.kind, energy: s.energy, tendrils: s.tendrils, sound: s.sound, say: PET_SAYS[s.kind][env.lang()] });
  const stop = () => { if (timer !== null) env.clearTimer(timer); timer = null; };
  const arm = (ms: number) => { stop(); timer = env.setTimer(() => tick(), ms); };
  /** vừa có thao tác: nghĩ và vẽ ngay trong lúc nhận tin, không đợi hẹn giờ (Windows làm tròn lên chừng 15,6 ms). Đang chạy theo lớp phủ hay vừa vẽ xong thì tick tự hoãn */
  const atOnce = () => { stop(); tick(); };

  /** đã né xong: không vẽ, không kêu, không hẹn giờ cho tới khi con trỏ ra khỏi vùng */
  const gone = () => away && brain!.frame.life <= 0;

  function close(): void { stirred = -Infinity; stop(); if (win?.alive()) win.destroy(); win = null; brain = null; at = stamp = null; sent = []; beating = hidden = leaving = away = false; }

  function open(s: SymbiSettings): boolean {
    const p = env.cursor(), t = env.now(), room = env.display(p); scale = petScale(s); grow = null;
    at = spot(p.x, p.y, room);
    win = env.open(at);
    if (!win) return false;
    brain = createSymbiBrain(options(s)); stamp = null; beating = hidden = leaving = away = false;
    win.look(look(s));
    brain.room(room); brain.pointer(p.x, p.y, t);
    const f = draw(t, 0.016); place(f.wx, f.wy); win.frame(f); win.show();
    return true;
  }

  /** chỗ của cửa sổ khi thân ở (x, y), đang đổi cỡ thì giữ cỡ lớn cho tới lúc xong: thừa ra một ô lưới để tầm vươn không bao giờ bị cắt */
  function spot(x: number, y: number, room: SymbiScreen): Box {
    const n = grid(room.k ?? 1), side = Math.ceil((WINDOW * (grow ? Math.max(grow.from, grow.to) : scale)) / n + 1) * n, on = (v: number, from: number) => from + Math.round((v - from) / n) * n;
    return { x: on(x - side / 2, room.x), y: on(y - side * 0.52, room.y), width: side, height: side };
  }
  function place(x: number, y: number): void {
    unheard = 0;
    const to = sent.filter((b) => b.x === x && b.y === y).at(-1);
    if (!to || !win?.alive() || hidden || (at && at.x === x && at.y === y && at.width === to.width)) return;
    at = to; win.bounds(at);
  }

  function draw(t: number, dt: number): SymbiShot {
    if (grow) { grow.t = Math.min(1, grow.t + dt / RESIZE); const u = grow.t; scale = u === 1 ? grow.to : grow.from + (grow.to - grow.from) * u * u * (3 - 2 * u); if (u === 1) grow = null; if (set) brain!.options(options(set)); }
    // đang nằm ngủ thì khung tới thưa (chừng 150 ms): bước đủ giờ thật, không thì nhịp thở trên hình chậm dần so với tiếng
    const f = brain!.step(Math.min(brain!.pace() > 80 ? 0.25 : LONGEST, dt)), room = env.display(f), want = spot(f.x, f.y, room);
    drawn = t; sent.push(want); if (sent.length > 6) sent.shift();
    win!.raise();
    return { ...f, wx: want.x, wy: want.y, side: want.width, live: !gone() && brain!.pace() === 16, hz: room.hz || 60, scale };
  }

  /** hỏi chuột rồi mới nghĩ */
  function sense(t: number): number { const p = env.cursor(); brain!.room(env.display(p)); brain!.pointer(p.x, p.y, t); return brain!.pace(); }

  function tick(): void {
    timer = null;
    if (!brain || !win || !set) return;
    // trang vẽ chết (hết bộ nhớ…): mở lại từ đầu
    if (!win.alive()) { const s = set; close(); if (s.pet) { set = s; arm2(s); } return; }
    if (env.blocked() && !leaving) { if (!hidden) { hidden = true; win.frame({ ...brain.frame, life: 0, hits: [], wx: at?.x ?? 0, wy: at?.y ?? 0, side: at?.width ?? 0, live: false, hz: env.display(brain.frame).hz || 60, scale }); win.hide(); } return; } // khung chót để tiếng đang kêu tắt theo
    const t = env.now(); dodge(t);
    if (gone()) { doze(t); return; }
    const since = t - drawn;
    if (beating && brain.pace() === 16 && since < BEAT_LOST) { arm(BEAT_LOST - since); return; }
    beating = false;
    if (brain.pace() === 16 && since < FRAME) { arm(SPIN); return; }
    if (brain.pace() === 16 && unheard >= UNHEARD && since < HOLD) { arm(HOLD - since); return; }
    const pace = sense(t);
    if (pace > 0 && since >= pace - 4) { stamp = null; unheard = pace === 16 ? unheard + 1 : 0; win.frame(draw(t, since / 1000)); }
    if (leaving && brain.frame.life <= 0) { close(); return; }
    rest(t);
  }
  /** Con trỏ vào vùng cửa sổ hệ thống: thú cưng tan nhanh. Ra rồi thì đặt lại ngay cạnh con trỏ mà hiện dần, không chạy từ chỗ cũ tới.
   *  Nằm góc màn hình thì thú cưng ở yên. */
  function dodge(t: number): void {
    const shut = shade.shut(t), go = shut && !leaving && set!.mode === "follow";
    if (go === away) return;
    away = go;
    if (leaving) return;
    brain!.alive(!go, true);
    if (go) return;
    const p = env.cursor(); brain!.room(env.display(p)); brain!.land(p.x, p.y); drawn = t - 16; stamp = null; beating = false;
  }
  /** né xong thì chỉ hẹn giờ khi con trỏ đã ra khỏi vùng */
  function doze(t: number): void { beating = false; stop(); const ms = shade.wait(t); if (ms !== null) arm(ms); }
  /** hẹn lần xem kế tiếp; trừ thời gian đã dùng để giữ đều nhịp */
  function rest(t: number): void {
    if (gone()) { doze(t); return; }
    const next = brain!.pace(), eager = t - stirred < STIRRED;
    if (next !== 16) beating = false;
    arm(next === 16 ? (beating ? BEAT_LOST : SPIN) : eager || (next !== 0 && petAsCursor(set!)) ? Math.max(4, Math.min(next || CURSOR_POLL, CURSOR_POLL) - (env.now() - t)) : next === 0 ? DEEP_POLL : next <= 33 ? Math.max(4, next - (env.now() - t)) : Math.min(next, REST_POLL));
  }
  const arm2 = (s: SymbiSettings) => { if (open(s)) arm(16); };

  return {
    get running() { return brain !== null; },
    apply(s) {
      set = s;
      if (!s.pet) { if (brain && !leaving) { if (hidden || gone()) { close(); return; } leaving = true; away = false; brain.alive(false); arm(0); } return; }
      if (!brain || !win) { arm2(s); return; }
      if (leaving) { leaving = false; brain.alive(true); }
      const to = petScale(s); if (to !== (grow?.to ?? scale)) { if (env.calm() || hidden || gone()) { scale = to; grow = null; } else grow = { from: scale, to, t: 0 }; }
      brain.options(options(s)); win.look(look(s)); arm(0);
    },
    signal(s) {
      if (s.kind === "above") { shade.over(s.on, env.now()); if (brain && set && !hidden) { dodge(env.now()); arm(0); } return; }
      if (!brain) return;
      // chuột vừa nhúc nhích sau một lúc yên: đang hẹn thưa thì xem luôn, khỏi đợi tới lần hỏi kế
      if (s.kind === "moved") { if (!hidden && !away && !leaving && brain.pace() !== 16) { stirred = env.now(); atOnce(); } return; }
      // đang ẩn vẫn phải nhận trạng thái (hình con trỏ, nhả nút): tiến trình phụ chỉ báo khi có thay đổi.
      // Bấm, cuộn trong menu Start thì không phải chuyện của thú cưng
      if (s.kind === "shape") brain.shape(s.shape);
      else if (s.kind === "button" && (!(hidden || away) || !s.down)) {
        // bấm xuống thì lấy chỗ con trỏ lúc này: dùng chỗ của lần hỏi trước, bấm ngay sau khi rê sẽ bị đọc thành kéo
        if (s.down) { if (!leaving) win?.press(); if (!(hidden || away)) sense(env.now()); }
        brain.button(s.button, s.down);
      }
      else if (hidden || away) return;
      else if (s.kind === "wheel") brain.wheel(s.notches, s.side);
      else if (s.kind === "volume") brain.volume();
      else return;
      if (!hidden && brain.pace() === 16) atOnce();
    },
    beat(now) {
      if (!brain || !win || !set || hidden || timer === null || brain.pace() !== 16) return null;
      if (!win.alive() || (env.blocked() && !leaving)) { arm(0); return null; }
      const t = env.now(); dodge(t); if (gone()) return null;
      const given = typeof now === "number" && Number.isFinite(now) ? now : t, was = stamp;
      // Bước theo dấu giờ của màn hình chứ không theo lúc tin tới: tin tới sớm muộn vài ms là hình giật dù đủ khung. Gọi dồn trong cùng một nhịp thì bỏ
      if (was !== null ? given - was < 3 : t - drawn < 3) return null;
      stamp = given; beating = true; unheard = 0; sense(t);
      const shot = draw(t, (was === null ? t - drawn : given - was) / 1000);
      if (leaving && shot.life <= 0) { close(); return shot; }
      // còn chạy thì lưới đỡ cứ nằm đó; vừa thôi chạy thì hẹn theo nhịp nghỉ
      if (!shot.live) rest(t);
      return shot;
    },
    place,
    refresh() {
      if (!brain || !win || !set) return;
      if (env.blocked()) { arm(0); return; }
      if (hidden) { hidden = false; at = stamp = null; beating = false; drawn = env.now() - 16; win.show(); }
      brain.options(options(set)); win.look(look(set)); arm(0);
    },
    dispose() { set = null; close(); },
  };
}
