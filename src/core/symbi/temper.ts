// Tính nết của từng loài, toàn số: để ý bao lâu mới đi, đi bằng sức chân nào, đứng cách bao xa, rảnh thì làm gì, bị chọc thì giận tới đâu.
// Não (brain.ts) chỉ đọc bảng này; muốn một con khác đi thì sửa ở đây. Quãng đường tính bằng px ở cỡ 100%.
import type { SymbiKind, SymbiWhim } from "./types";

/** cách dùng sức chân */
export interface Legs {
  /** tốc độ muốn đi = base + slope × quãng còn lại, không quá top: gần thì thong thả, xa thì chạy */
  base: number; slope: number; top: number;
  /** sức đạp và sức hãm (px/s²) */
  accel: number; brake: number;
  /** bắt đầu hãm sớm hay muộn, tính như thể sức hãm là chừng này: càng nhỏ càng giảm tốc sớm và tới nơi êm */
  trust: number;
  /** hăng quá hãm không kịp: chạy lố rồi mới quay lại */
  rash: boolean;
  /** cơ bắp đáp nhanh cỡ nào (1/giây) */
  snap: number;
  /** biết mình cần chừng này giây mới hãm được nên bắt đầu hãm sớm hơn từng ấy: chạy nhanh vẫn dừng đúng chỗ */
  foresee: number;
  /** đón đầu bao nhiêu phần tốc độ của con trỏ */
  lead: number;
  /** đi vòng cung tới đích: lệch ngang bằng chừng này phần quãng còn lại */
  curve: number;
  /** nhịp dồn rồi chùng khi trườn, 0 = đi đều */
  surge: number;
}
export interface Temper {
  legs: Legs;
  /** đứng cách con trỏ, so với BRAIN.leash */
  leash: number;
  /** giây để ý trước khi nhấc chân; con trỏ còn chạy thì chờ thêm tối đa `lurk` giây cho nó chậm lại */
  react: number; lurk: number;
  /** con trỏ rời khỏi chỗ đứng quen quá chừng này mới đáng đi */
  start: number;
  /** con trỏ dừng trong tầm `watchFar` thì có `watch` phần cơ hội chỉ ngồi nhìn theo, trong `watchSec` giây */
  watch: number; watchFar: number; watchSec: readonly [number, number];
  /** đứng yên mà con trỏ động đậy trong tầm thì để ý tới mức này; để ý nhanh cỡ nào */
  heed: number; heedRate: number;
  /** thể lực: giây chạy tới kiệt, giây đi tới kiệt, giây nghỉ để hồi đầy */
  tire: { run: number; walk: number; rest: number };
  /** mức vui lúc bình thường, mức vui thêm khi con trỏ tới gần, tốc độ đổi */
  glee: { base: number; near: number; rate: number };
  /** bấm dồn quá `patience` cái thì mỗi cái thêm giận và cảnh giác; bị lắc choáng, bị kéo hay giữ lâu (mỗi giây) cũng giận */
  cross: { patience: number; huff: number; wary: number; shaken: number; tug: number;
    /** giây để nguôi hẳn, giây hết cảnh giác, giây sau khi bị chọc chưa thể vui lại */
    cool: number; ease: number; grudge: number;
    /** giận hết cỡ thì đứng xa thêm chừng này lần; có ngoảnh mặt đi không */
    away: number; avert: boolean };
  /** thích làm gì lúc rảnh, và nghỉ bao lâu giữa hai việc (giây) */
  taste: Readonly<Record<SymbiWhim, number>>; rest: readonly [number, number];
}

export const TEMPER: Readonly<Record<SymbiKind, Temper>> = {
  // lanh lẹ, điềm tĩnh: chuột đi là đi ngay, tới nơi êm ru rồi ngồi xuống cạnh con trỏ; hay chải chuốt; giận dai
  cat: {
    legs: { base: 170, slope: 4.6, top: 1350, accel: 7600, brake: 21000, trust: 4700, rash: false, snap: 20, foresee: 0.085, lead: 0.75, curve: 0, surge: 0 },
    leash: 0.56, react: 0.05, lurk: 0, start: 12, watch: 0, watchFar: 170, watchSec: [0, 0], heed: 0.55, heedRate: 26.6,
    tire: { run: 14, walk: 110, rest: 12 }, glee: { base: 0.12, near: 0.12, rate: 3 },
    cross: { patience: 4, huff: 0.34, wary: 0.25, shaken: 0.95, tug: 0.16, cool: 9, ease: 5, grudge: 5, away: 1.15, avert: true },
    taste: { gaze: 3, groom: 3, stretch: 1.2, stalk: 1.6, sniff: 0.8, nuzzle: 1, yawn: 0.6 }, rest: [2.5, 8],
  },
  // nồng nhiệt: thấy là chạy, tới nơi vẫy đuôi thè lưỡi; giận chóng quên
  dog: {
    legs: { base: 230, slope: 5, top: 1400, accel: 8000, brake: 21000, trust: 5600, rash: false, snap: 20, foresee: 0.07, lead: 0.75, curve: 0, surge: 0 },
    leash: 0.56, react: 0.03, lurk: 0, start: 12, watch: 0, watchFar: 60, watchSec: [0, 0], heed: 0.3, heedRate: 26,
    tire: { run: 20, walk: 160, rest: 8 }, glee: { base: 0.42, near: 0.35, rate: 6 },
    cross: { patience: 8, huff: 0.2, wary: 0.2, shaken: 0.35, tug: 0, cool: 2.4, ease: 2.6, grudge: 1.2, away: 0.3, avert: false },
    taste: { gaze: 1.2, groom: 1.2, stretch: 3, stalk: 1.6, sniff: 2.6, nuzzle: 2, yawn: 0.4 }, rest: [1.2, 4],
  },
  // săn mồi: im, dò bằng tua, chờ con trỏ chậm lại rồi lao một mạch và dừng phắt; không ngáp, ít chải chuốt
  venom: {
    legs: { base: 620, slope: 5, top: 1700, accel: 8500, brake: 9500, trust: 2600, rash: false, snap: 24, foresee: 0, lead: 1, curve: 0, surge: 0.42 },
    leash: 1, react: 0.5, lurk: 0.45, start: 34, watch: 0, watchFar: 210, watchSec: [0, 0], heed: 0.7, heedRate: 9,
    tire: { run: 26, walk: 200, rest: 14 }, glee: { base: 0.05, near: 0.05, rate: 2 },
    cross: { patience: 6, huff: 0.24, wary: 0.3, shaken: 0.6, tug: 0.05, cool: 5, ease: 6, grudge: 3, away: 0.75, avert: false },
    taste: { gaze: 3, groom: 0.7, stretch: 0.6, stalk: 2.6, sniff: 2.2, nuzzle: 1.4, yawn: 0 }, rest: [3.5, 9],
  },
};

/** đang bám vào vật bị kéo hoặc né menu: không có chỗ cho tính nết, bám thật sát */
export const KEEN: Legs = { base: 260, slope: 15, top: 9000, accel: 200000, brake: 200000, trust: 14000, rash: false, snap: 90, foresee: 0, lead: 1, curve: 0, surge: 0 };
