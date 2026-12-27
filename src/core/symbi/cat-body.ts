// Vóc dáng và tư thế riêng của mèo: đầu tròn cao, cổ thon, lưng ngang, chân dài gọn, đuôi mảnh.
import { pose, type Body } from "./beast-pose";

/** dáng đứng thon: hông và ngực nhỏ lại so với khung chung */
const SLIM = { gh: -1.9, gc: -1.3 };
export const CAT_BODY: Body = {
  head: 15.4, tail: 4.5,
  poses: {
    stand: pose(-11, 21, 7, 21.6, 12, 36, { tl: 0.95, tc: 0.12, ...SLIM }),
    prowl: pose(-11.5, 21, 8, 21.2, 15, 34, { tl: 0.8, tc: 0.12, ...SLIM }),
    run: pose(-13.5, 20.3, 11.5, 20.6, 21, 30, { tl: 0.16, tc: 0.12, ear: 0.7, gh: -3, gc: -1.7 }),
    sit: pose(-5, 12, 1.2, 24, 4.4, 42.5, { gh: 2.4, gc: -1.5, tl: 0.1, tc: 0, wrap: 1 }),
    loaf: pose(-14, 10.4, 3, 11.4, 10.5, 24.5, { gh: 1.2, gc: 0.6, tuck: 1, tl: 0, wrap: 1, hug: 0.25 }),
    curl: pose(-12, 10, 1.5, 9.6, 11.5, 14, { gh: 1.1, gc: 0.8, tuck: 1, tl: 0, wrap: 0.5, hug: 1, ear: 0.08 }),
    stretch: pose(-12.5, 22.5, 7, 11.4, 13.5, 25.5, { tl: 1.05, tc: 0.1, hp: 0.1, gh: -1.7, gc: -1.6 }),
    crouch: pose(-11.5, 15.4, 6.5, 13.8, 14, 25.5, { tl: -0.1, tc: 0.13, gh: -0.8, gc: -1.2 }),
    call: pose(-11, 21, 6.5, 22, 11, 37, { tl: 1, tc: 0.1, ear: 0.35, hp: 0.42, ...SLIM }),
    rear: pose(-7, 14.6, -0.5, 27.6, 2, 43, { tl: 0.5, tc: 0.1, hp: 0.1, gh: -0.8, gc: -1.3 }),
    /** ngay sau khi vỗ: rạp ngực, chúi đầu theo chân, mông vẫn cao */
    pounce: pose(-11, 20.8, 7.5, 15, 12, 30, { tl: 0.85, tc: 0.1, hp: -0.12, ...SLIM }),
    /** vỗ khi đứng: hông giữ nguyên, chỉ ngực và đầu nhấc lên rồi hụp xuống; both: vỗ hai chân; sit…: vỗ khi đang ngồi */
    lift: pose(-11, 20.4, 5, 25.2, 8, 40.6, { tl: 0.85, tc: 0.11, hp: 0.08, ...SLIM }),
    slam: pose(-11, 21, 8, 16.8, 13.5, 30.4, { tl: 0.95, tc: 0.1, hp: -0.1, ...SLIM }),
    both: pose(-10, 19, 1.2, 28.4, 3.5, 44, { tl: 0.6, tc: 0.12, hp: 0.12, gh: -1.4, gc: -1.3 }),
    sitLift: pose(-5.2, 12, 1, 25.6, 3.8, 43.6, { gh: 2.4, gc: -1.7, tl: 0.1, tc: 0, wrap: 1, hp: 0.06 }),
    sitSlam: pose(-5.6, 12.4, 4.6, 20, 9.5, 34.4, { gh: 2.5, gc: -1.5, tl: 0.1, tc: 0, wrap: 1, hp: -0.08 }),
    ball: pose(-2.5, 13.5, 2.5, 13.5, 4.5, 15.5, { gh: 3.4, gc: 3.8, tuck: 1, tl: 0.2, tc: 0.4, ear: 0.7 }),
    /** choáng: bẹp dí trên sàn, cằm chạm đất, chân sau chổng lên */
    flop: pose(-9.5, 9.6, 5.5, 9.4, 16.5, 13, { gh: 0.4, gc: -0.3, tl: 0, wrap: 1, ear: 0.4 }),
    stalk: pose(-13, 13.3, 5.5, 12.8, 15, 22.5, { tl: -0.42, tc: 0.12, gh: -0.8, gc: -1.2 }),
    sniff: pose(-11, 20.4, 7.5, 18, 18, 25.5, { tl: 0.85, tc: 0.12, hp: -0.1, ...SLIM }),
    nuzzle: pose(-11, 21, 7.5, 20.6, 14, 33, { tl: 0.95, tc: 0.08, hp: 0.1, ...SLIM }),
    bend: pose(-5, 12, 1.6, 23.4, 6, 39, { gh: 2.4, gc: -1.5, tl: 0.1, tc: 0, wrap: 1 }),
  },
};
