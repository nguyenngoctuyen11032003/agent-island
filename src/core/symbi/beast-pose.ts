// Tư thế của thú bốn chân: các số đo mà beast.ts trộn mềm với nhau. Mỗi loài có bảng riêng (cat-body.ts, dog-body.ts).
export const KEYS = ["pf", "pu", "cf", "cu", "hf", "hu", "ar", "tuck", "seat", "coil", "tl", "tc", "ear", "hp", "roll", "wrap", "gh", "gc", "ff"] as const;
export type Pose = Record<(typeof KEYS)[number], number>;
/** pf/pu: hông (trước, cao); cf/cu: ngực; hf/hu: đầu; ar: lưng cong lên; tuck: co chân dưới thân; seat: ngồi bệt (bàn chân sau đặt cả gót); coil: cuộn tròn; tl/tc: đuôi (nâng, cong); ear: cụp tai; hp: ngửa đầu;
 *  roll: nằm nghiêng (phần của nửa vòng); wrap: đuôi nằm trên sàn vòng quanh thân; gh/gc: hông, ngực nở thêm; ff: chân trước đặt xa ngực thêm */
export const pose = (pf: number, pu: number, cf: number, cu: number, hf: number, hu: number, o: Partial<Pose> = {}): Pose => ({ pf, pu, cf, cu, hf, hu, ar: 0, tuck: 0, seat: 0, coil: 0, tl: 0.75, tc: 0.13, ear: 0, hp: 0, roll: 0, wrap: 0, gh: 0, gc: 0, ff: 0, ...o });
export type PoseName = "stand" | "prowl" | "run" | "sit" | "loaf" | "curl" | "stretch" | "crouch" | "call" | "rear" | "pounce" | "reel" | "flop" | "stalk" | "sniff" | "nuzzle" | "groom";
/** khác nhau giữa các loài: cỡ đầu, đốt đuôi, xương chân sau (đùi, cẳng, bàn) và chân trước (cánh, cẳng, cổ chân), bề ngang hông và ngực, nửa khoảng cách hai chân, bước chân, bảng tư thế */
export interface Body { head: number; tail: number; hind: readonly [number, number, number]; fore: readonly [number, number, number]; wide: { hip: number; chest: number; waist: number }; track: { hind: number; front: number }; step: { reach: number; slow: number; more: number; raise: readonly [number, number, number] }; poses: Record<PoseName, Pose> }
