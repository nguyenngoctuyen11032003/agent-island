// Tư thế của thú bốn chân: các số đo mà beast.ts trộn mềm với nhau. Mỗi loài có bảng riêng (cat-body.ts, dog-body.ts).
export const KEYS = ["pf", "pu", "cf", "cu", "hf", "hu", "tuck", "tl", "tc", "ts", "ear", "hp", "roll", "wrap"] as const;
export type Pose = Record<(typeof KEYS)[number], number>;
/** pf/pu: hông (trước, cao); cf/cu: ngực; hf/hu: đầu; tuck: co chân; tl/tc/ts: đuôi (nâng, cong, sang bên); ear: cụp tai; hp: ngửa đầu; roll: nằm ngửa; wrap: đuôi quấn quanh người */
export const pose = (pf: number, pu: number, cf: number, cu: number, hf: number, hu: number, o: Partial<Pose> = {}): Pose => ({ pf, pu, cf, cu, hf, hu, tuck: 0, tl: 0.75, tc: 0.13, ts: 0, ear: 0, hp: 0, roll: 0, wrap: 0, ...o });
export type PoseName = "stand" | "prowl" | "run" | "sit" | "loaf" | "curl" | "stretch" | "crouch" | "call" | "rear" | "pounce" | "ball" | "flop";
/** khác nhau giữa các loài: cỡ đầu, độ dài một đốt đuôi, đuôi dựng thêm, nhịp vẫy khi vui, bảng tư thế */
export interface Body { head: number; tail: number; lift: number; wag: number; poses: Record<PoseName, Pose> }
