// Vóc dáng và tư thế riêng của mèo: đầu nêm to, cổ chảy vào ngực, chân ngắn, đuôi dài.
import { pose, type Body } from "./beast-pose";

export const CAT_BODY: Body = {
  head: 15.4, tail: 4.5,
  poses: {
    stand: pose(-12, 19, 8, 19.4, 13.5, 34, { tl: 0.85, tc: 0.12, gh: -0.7, gc: -0.3 }),
    prowl: pose(-12.5, 18.4, 9, 18.4, 16.5, 31.5, { tl: 0.7, tc: 0.12, gh: -0.8, gc: -0.4 }),
    run: pose(-14, 20, 12, 19.4, 22, 28, { tl: 0.24, tc: 0.03, ear: 0.9, gh: -1.8, gc: -1.1 }),
    sit: pose(-6.5, 12.4, 1.5, 21, 6.5, 38.5, { gh: 3.8, gc: -1, tl: 0.1, tc: 0, wrap: 1 }),
    loaf: pose(-12, 10.4, 3, 11, 10.5, 23, { gh: 1.6, gc: 1, tuck: 1, tl: 0, wrap: 0.5, hug: 1 }),
    curl: pose(-13, 10, 1.5, 9.6, 12, 14, { gh: 1.3, gc: 1, tuck: 1, tl: 0, wrap: 0.5, hug: 1, ear: 0.08 }),
    stretch: pose(-13, 21.5, 7, 11.4, 13.5, 25.5, { tl: 1.05, tc: 0.1, hp: 0.1, gh: -0.6, gc: -0.8 }),
    crouch: pose(-12, 16.6, 6.5, 13, 14.5, 25.5, { tl: -0.1, tc: 0.13, gc: -0.5 }),
    call: pose(-12, 19, 7.5, 19.8, 12.5, 35.5, { tl: 0.95, tc: 0.1, gh: -0.7, gc: -0.3, ear: 0.35, hp: 0.42 }),
    rear: pose(-7.5, 14, -0.5, 27, 2.5, 42, { tl: 0.5, tc: 0.1, hp: 0.1 }),
    /** ngay sau khi vỗ: rạp ngực, chúi đầu theo chân, mông vẫn cao */
    pounce: pose(-11.5, 19.4, 7.5, 14, 11.5, 29, { tl: 0.85, tc: 0.1, hp: -0.12 }),
    /** vỗ khi đứng: hông giữ nguyên, chỉ ngực và đầu nhấc lên rồi hụp xuống; both: vỗ hai chân; sit…: vỗ khi đang ngồi */
    lift: pose(-12, 18.6, 5.6, 23.6, 9, 39, { tl: 0.78, tc: 0.11, hp: 0.08, gh: -0.6, gc: -0.3 }),
    slam: pose(-12, 19.6, 8.6, 15.4, 14.5, 28.8, { tl: 0.95, tc: 0.1, hp: -0.1, gh: -0.7, gc: -0.3 }),
    both: pose(-11, 17.6, 1.6, 27.4, 4, 42.6, { tl: 0.6, tc: 0.12, hp: 0.12, gh: -0.2, gc: -0.3 }),
    sitLift: pose(-6.7, 12.4, 1, 23, 5.2, 40.6, { gh: 3.7, gc: -1, tl: 0.1, tc: 0, wrap: 1, hp: 0.06 }),
    sitSlam: pose(-6.9, 12.7, 5, 17.8, 11, 32.6, { gh: 3.5, gc: -0.8, tl: 0.1, tc: 0, wrap: 1, hp: -0.08 }),
    ball: pose(-2.5, 13.5, 2.5, 13.5, 4.5, 15.5, { gh: 3.4, gc: 3.8, tuck: 1, tl: 0.2, tc: 0.4, ear: 0.7 }),
    /** choáng: bẹp dí trên sàn, cằm chạm đất, chân sau chổng lên */
    flop: pose(-9.5, 9.6, 5.5, 9.4, 16.5, 13, { gh: 0.8, tl: 0, wrap: 1, ear: 0.4 }),
    stalk: pose(-13.5, 14.2, 5.5, 11.6, 15.5, 21.5, { tl: -0.42, tc: 0.12, gc: -0.6 }),
    sniff: pose(-12, 18.4, 8, 16, 19, 24, { tl: 0.8, tc: 0.12, gh: -0.6, hp: -0.1 }),
    nuzzle: pose(-12, 19, 8.5, 18.6, 15.5, 31, { tl: 0.95, tc: 0.08, hp: 0.1, gh: -0.7, gc: -0.3 }),
    bend: pose(-6.5, 12.4, 2, 20.5, 8, 35, { gh: 3.8, gc: -1, tl: 0.1, tc: 0, wrap: 1 }),
  },
};
