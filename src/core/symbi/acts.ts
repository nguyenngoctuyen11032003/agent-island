// Luật chọn hành động, viết thành bảng: hàng nào thắng, từ đâu sang được đâu, việc nào cấm lúc nào, mỗi việc gồm những chặng nào.
// Mọi hàm ở đây thuần, không nhớ gì; não chỉ tra bảng.
import { POUNCE_AT, type SymbiAct, type SymbiWhim } from "./types";

/** cờ tình huống, gộp thành một số cho khỏi cấp phát */
export const SEE = { dizzy: 1, roar: 2, wake: 4, purr: 8, drag: 16, hold: 32, roll: 64, wait: 128, fast: 256, going: 512, late: 1024, drowsy: 2048, whim: 4096, cross: 8192, calm: 16384, busy: 32768 } as const;
const S = SEE;

export interface Rule { act: SymbiAct; /** phải có một trong các cờ này (0 = lúc nào cũng được) */ when: number; /** có cờ nào trong này thì thôi */ not: number }
/** Bảng ưu tiên: hàng trên thắng hàng dưới. */
export const PRIORITY: readonly Rule[] = [
  { act: "dizzy", when: S.dizzy, not: S.calm },
  { act: "roar", when: S.roar, not: 0 },
  { act: "wake", when: S.wake, not: 0 },
  { act: "purr", when: S.purr, not: S.cross | S.calm }, // đang giận thì vuốt cũng không vui
  { act: "grip", when: S.drag, not: 0 },
  { act: "charge", when: S.hold, not: 0 },
  { act: "scroll", when: S.roll, not: 0 },
  { act: "load", when: S.wait, not: S.late },
  // nhào tới hay nép lại là do chính nó muốn, không phải đang đuổi theo chuột
  { act: "run", when: S.fast, not: S.whim },
  { act: "move", when: S.going, not: S.whim },
  { act: "sleep", when: S.late, not: S.drag | S.hold | S.roll | S.going | S.whim | S.busy },
  { act: "rest", when: S.drowsy, not: S.drag | S.hold | S.roll | S.going | S.whim | S.busy },
  { act: "idle", when: 0, not: 0 },
];
export function pick(see: number): SymbiAct {
  for (const r of PRIORITY) if ((r.when === 0 || (see & r.when) !== 0) && (see & r.not) === 0) return r.act;
  return "idle";
}
export const rank = (a: SymbiAct): number => PRIORITY.length - PRIORITY.findIndex((r) => r.act === a);

const AWAKE = ["idle", "move", "run", "grip", "charge", "scroll", "load", "roar", "purr", "dizzy"] as const;
/** Bảng chuyển: từ mỗi hành động sang thẳng được những gì. Ngủ chỉ ra bằng cách tỉnh dậy; muốn nằm hay ngủ thì phải yên trước đã. */
export const NEXT: Readonly<Record<SymbiAct, readonly SymbiAct[]>> = {
  idle: [...AWAKE, "rest", "sleep"], rest: [...AWAKE, "sleep"], sleep: ["wake"], wake: AWAKE,
  move: AWAKE, run: AWAKE, grip: AWAKE, charge: AWAKE, scroll: AWAKE, load: AWAKE, roar: AWAKE, purr: AWAKE, dizzy: AWAKE,
};
/** muốn sang `to`: đi thẳng nếu bảng cho, không thì qua chặng giữa */
export const route = (from: SymbiAct, to: SymbiAct): SymbiAct => (from === to || NEXT[from].includes(to) ? to : from === "sleep" ? "wake" : "idle");
/** vừa xong việc khác thì đứng yên chừng này giây rồi mới nằm hoặc ngủ */
export const SETTLE = 0.25;

/** tâm trạng cần để bắt đầu (và làm tiếp) một việc tự làm */
export interface WhimRule { /** thể lực tối thiểu */ energy: number; /** giận, cảnh giác tối đa */ huff: number; wary: number; /** gắn bó tối thiểu */ bond: number; /** làm được khi nằm ở góc màn hình */ corner: boolean; /** việc vui: vừa bị chọc giận thì chưa */ glad: boolean }
export const WHIM_RULES: Readonly<Record<SymbiWhim, WhimRule>> = {
  gaze: { energy: 0, huff: 1, wary: 1, bond: 0, corner: true, glad: false },
  groom: { energy: 0.1, huff: 1, wary: 0.7, bond: 0, corner: true, glad: false },
  stretch: { energy: 0.3, huff: 0.3, wary: 0.5, bond: 0, corner: true, glad: true },
  stalk: { energy: 0.4, huff: 0.3, wary: 0.6, bond: 0, corner: false, glad: true },
  sniff: { energy: 0.1, huff: 0.5, wary: 0.9, bond: 0, corner: true, glad: false },
  nuzzle: { energy: 0.1, huff: 0.1, wary: 0.3, bond: 0.2, corner: false, glad: true },
  yawn: { energy: 0, huff: 0.6, wary: 0.5, bond: 0, corner: true, glad: false },
};
export interface Mood { energy: number; huff: number; wary: number; bond: number }
export function fits(w: SymbiWhim, m: Mood, corner: boolean, cross: boolean): boolean {
  const r = WHIM_RULES[w];
  return m.energy >= r.energy && m.huff <= r.huff && m.wary <= r.wary && m.bond >= r.bond && (r.corner || !corner) && !(r.glad && cross);
}

export const PHASES = ["notice", "wind", "act", "after", "back"] as const;
export type Phase = (typeof PHASES)[number];
/** Mỗi việc đi qua năm chặng: nhận biết, lấy đà, hành động, dư chấn, trở về. Số = tiến độ (wu) lúc chặng kế bắt đầu. */
export const PHASE_AT: Readonly<Record<SymbiWhim, readonly [wind: number, act: number, after: number, back: number]>> = {
  gaze: [0.06, 0.14, 0.8, 0.9], groom: [0.05, 0.17, 0.82, 0.93], stretch: [0.06, 0.16, 0.7, 0.84], stalk: [0.16, POUNCE_AT, 0.86, 0.94],
  sniff: [0.06, 0.12, 0.8, 0.9], nuzzle: [0.05, 0.14, 0.82, 0.92], yawn: [0.08, 0.2, 0.66, 0.84],
};
export function phaseOf(w: SymbiWhim, u: number): Phase { const p = PHASE_AT[w]; return u < p[0] ? "notice" : u < p[1] ? "wind" : u < p[2] ? "act" : u < p[3] ? "after" : "back"; }
