// Vóc dáng và tư thế riêng của mèo.
import { pose, type Body } from "./beast-pose";

export const CAT_BODY: Body = {
  head: 14.6, tail: 4.5, lift: 0.35, wag: 1.7,
  poses: {
    stand: pose(-9.5, 15.5, 8, 16.5, 14, 30.5),
    prowl: pose(-10, 15.5, 9, 15.5, 17, 27, { tl: 0.55, tc: 0.13 }),
    run: pose(-12, 16, 11, 16.5, 20.5, 25.5, { tl: 0.1, tc: 0.03, ear: 0.5 }),
    sit: pose(-6, 10.5, 1.5, 19, 5, 34.5, { tl: -0.1, wrap: 1 }),
    loaf: pose(-8, 9.3, 5.5, 9.8, 12, 20, { tuck: 0.9, tl: -0.1, wrap: 1.12 }),
    curl: pose(-7.5, 9, 5, 9, 12.5, 12.5, { tuck: 1, tl: -0.1, wrap: 1.35, ear: 0.15 }),
    stretch: pose(-11, 19, 8.5, 9.6, 17, 15.5, { tl: 1.25, tc: 0.12, ear: 0.15 }),
    crouch: pose(-9.5, 15, 7.5, 11, 15.5, 19.5, { tl: 0.3, tc: 0.1, ear: 0.1 }),
    call: pose(-9.5, 15.5, 7, 18, 11.5, 33.5, { tl: 0.95, tc: 0.06, ear: 0.2, hp: 0.42 }),
    rear: pose(-8, 13, 0.5, 26, 1.5, 42, { tl: 0.45, tc: 0.1, hp: 0.12 }),
    /** ngay sau khi vỗ: rạp ngực, chúi đầu theo chân, mông vẫn cao */
    pounce: pose(-10, 15.5, 8.5, 9.8, 15.5, 21, { tl: 0.85, tc: 0.09, hp: -0.1 }),
    ball: pose(-4.5, 12, 4.5, 12, 7.5, 13, { tuck: 1, tl: 0.2, tc: 0.4, ear: 0.6 }),
    flop: pose(-9, 10, 7.5, 10, 18, 10, { tuck: 0.35, roll: 1, tl: 0, tc: 0.12, ear: 0.2 }),
  },
};
