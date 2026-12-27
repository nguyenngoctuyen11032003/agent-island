// Vóc dáng và tư thế riêng của mèo: đầu tròn vừa thân, cổ liền, lưng ngang, thân đầy, chân ngắn mập, đuôi mảnh.
import { pose, type Body } from "./beast-pose";

/** dáng đứng: hông và ngực gọn lại so với khung chung */
const SLIM = { gh: -1.5, gc: -0.9 };
export const CAT_BODY: Body = {
  head: 14.2, tail: 4,
  poses: {
    stand: pose(-12.8, 22, 9.4, 22.4, 15, 36.5, { tl: 0.82, tc: 0.12, ...SLIM }),
    prowl: pose(-13.3, 22, 10.2, 22.2, 17.6, 35, { tl: 0.7, tc: 0.12, ...SLIM }),
    run: pose(-13.7, 21, 12, 21.2, 20.5, 31.6, { tl: 0.16, tc: 0.12, ear: 0.7, gh: -2.4, gc: -1.3 }),
    sit: pose(-5.4, 12.6, 1.4, 23.6, 4.4, 42, { gh: 1.4, gc: 0, tl: 0.1, tc: 0, wrap: 1 }),
    loaf: pose(-15, 11.4, 3.8, 12.4, 11.5, 25, { gh: -0.2, gc: -0.4, tuck: 1, tl: 0, wrap: 1, hug: 0.25 }),
    curl: pose(-12.6, 11, 2, 10.6, 11.5, 14.6, { gh: -0.2, gc: -0.2, tuck: 1, tl: 0, wrap: 0.5, hug: 1, ear: 0.08 }),
    stretch: pose(-12.9, 23.4, 8, 12.4, 14, 26, { tl: 1.05, tc: 0.1, hp: 0.1, gh: -1.3, gc: -1.2 }),
    crouch: pose(-12.7, 16.4, 8, 14.8, 15, 26, { tl: -0.1, tc: 0.13, gh: -0.8, gc: -1 }),
    call: pose(-11.4, 21.8, 7.5, 22.6, 11.2, 38.2, { tl: 1, tc: 0.1, ear: 0.35, hp: 0.42, ...SLIM }),
    rear: pose(-7.6, 15.4, -0.4, 28, 2.2, 43.4, { tl: 0.5, tc: 0.1, hp: 0.1, gh: -0.8, gc: -1.1 }),
    /** ngay sau khi vỗ: rạp ngực, chúi đầu theo chân, mông vẫn cao */
    pounce: pose(-11.4, 21.6, 8.5, 16, 12.4, 31, { tl: 0.85, tc: 0.1, hp: -0.12, ...SLIM }),
    /** vỗ khi đứng: hông giữ nguyên, chỉ ngực và đầu nhấc lên rồi hụp xuống; both: vỗ hai chân; sit…: vỗ khi đang ngồi */
    lift: pose(-11.4, 21.2, 6, 25.8, 8.4, 41.6, { tl: 0.85, tc: 0.11, hp: 0.08, ...SLIM }),
    slam: pose(-11.4, 21.8, 9, 17.6, 14, 31.6, { tl: 0.95, tc: 0.1, hp: -0.1, ...SLIM }),
    both: pose(-11, 20, 1.6, 29, 3.7, 44.4, { tl: 0.6, tc: 0.12, hp: 0.12, gh: -1.2, gc: -1.1 }),
    sitLift: pose(-5.6, 12.6, 1.2, 25.4, 4, 43.2, { gh: 1.4, gc: -0.4, tl: 0.1, tc: 0, wrap: 1, hp: 0.06 }),
    sitSlam: pose(-6, 13, 4.8, 20.2, 9.7, 34.6, { gh: 1.4, gc: -0.2, tl: 0.1, tc: 0, wrap: 1, hp: -0.08 }),
    ball: pose(-2.5, 14, 2.5, 14, 4.5, 16, { gh: 2.2, gc: 2.4, tuck: 1, tl: 0.2, tc: 0.4, ear: 0.7 }),
    /** choáng: bẹp dí trên sàn, cằm chạm đất, chân sau chổng lên */
    flop: pose(-10.5, 10.8, 6.6, 10.6, 17.5, 13.6, { gh: -0.6, gc: -0.6, tl: 0, wrap: 1, ear: 0.4 }),
    stalk: pose(-14.2, 14.4, 7, 14, 16.2, 23.4, { tl: -0.42, tc: 0.12, gh: -0.8, gc: -1 }),
    sniff: pose(-11.4, 21.2, 8.5, 18.8, 18.2, 26.6, { tl: 0.85, tc: 0.12, hp: -0.1, ...SLIM }),
    nuzzle: pose(-11.4, 21.8, 8.5, 21.4, 14.2, 34.2, { tl: 0.95, tc: 0.08, hp: 0.1, ...SLIM }),
    bend: pose(-5.4, 12.6, 1.8, 23, 6.2, 38.8, { gh: 1.4, gc: 0, tl: 0.1, tc: 0, wrap: 1 }),
  },
};
