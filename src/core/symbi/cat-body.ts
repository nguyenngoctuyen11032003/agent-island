// Vóc dáng và tư thế riêng của mèo: thon, vai thấp, chân đặt gần một đường thẳng, lưng dẻo, đuôi dài.
import { pose, type Body } from "./beast-pose";

export const CAT_BODY: Body = {
  head: 13.2, tail: 4.3, hind: [9.8, 10.2, 6], fore: [9.6, 10.8, 2.4], wide: { hip: 6.4, chest: 6.8, waist: 5.5 }, track: { hind: 3.6, front: 2.9 }, step: { reach: 23, slow: 1.05, more: 4.3, raise: [4.2, 6, 8] },
  poses: {
    stand: pose(-10.5, 20.4, 8.5, 20.4, 14.5, 32.5, { tl: 0.95, tc: 0.12, ar: 0.6 }),
    prowl: pose(-11, 20, 9, 19.6, 17.5, 29.2, { tl: 0.55, tc: 0.12 }),
    run: pose(-11.5, 18.6, 10.5, 18, 21, 25, { tl: 0.2, tc: 0.04, ear: 0.7 }),
    sit: pose(-6, 8.6, 2.6, 21.4, 6, 36.2, { seat: 1, wrap: 1, gh: 1.5, tl: 0, tc: 0, ar: 1.4 }),
    loaf: pose(-8.5, 7.4, 4.5, 8.2, 11, 18.5, { tuck: 1, wrap: 1, gh: 1.5, gc: 0.8, tl: 0, seat: 0.7, ar: 1.6 }),
    curl: pose(-8, 6.8, 5, 6.6, 9, 8.2, { tuck: 1, coil: 1, wrap: 1, gh: 1, gc: 0.6, tl: 0, seat: 0.7, ear: 0.1 }),
    stretch: pose(-10.5, 21, 9.5, 9, 17.5, 16.6, { tl: 1.35, tc: 0.06, hp: 0.12, ff: 11, ar: -3 }),
    crouch: pose(-9.5, 13.6, 8, 10.4, 16.5, 17.8, { tl: 0.1, tc: 0.14, ff: 4, ar: 1.2 }),
    call: pose(-10.5, 20.2, 8, 20.8, 13, 34, { tl: 1.05, tc: 0.1, ear: 0.2, hp: 0.4 }),
    rear: pose(-6.5, 13.4, -0.5, 25, 3, 38, { tl: 0.3, tc: 0.1, hp: 0.1, ar: -0.5 }),
    pounce: pose(-10.5, 19.2, 8, 12, 14, 23.4, { tl: 0.95, tc: 0.1, hp: -0.12, ff: 3 }),
    /** cuộn chuột: ngồi thẳng, hai chân trước khua luân phiên */
    reel: pose(-5.4, 8.8, -0.8, 22, 2, 36.6, { seat: 1, wrap: 1, gh: 1.6, tl: 0, tc: 0, ar: 1 }),
    /** choáng: nằm nghiêng, bốn chân duỗi */
    flop: pose(-9, 7, 7.5, 7, 17, 6.2, { roll: 0.42, tl: 0, tc: 0.04, ear: 0.4, tuck: 0.4 }),
    stalk: pose(-11, 13.4, 8, 9.4, 17.5, 15.4, { tl: -0.35, tc: 0.1, ff: 3, ear: -0.2 }),
    sniff: pose(-10.5, 19.8, 8.5, 15.4, 18.5, 18.5, { tl: 0.8, tc: 0.12, hp: -0.25, ff: 3 }),
    nuzzle: pose(-10.5, 20.2, 9, 19.6, 16.8, 30, { tl: 1.15, tc: 0.06, hp: 0.1, ar: 1.4 }),
    groom: pose(-6, 8.6, 3, 20.6, 8, 32.8, { seat: 1, wrap: 1, gh: 1.5, tl: 0, tc: 0, ar: 1.6 }),
  },
};
