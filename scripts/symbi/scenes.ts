// Các cảnh dùng chung cho bảng khung hình và phép đo: đủ 13 hành động, 7 việc tự làm, đi và chạy 8 hướng, rẽ ngược.
// Chỉ gọi mặt ngoài của não nên chạy được với cả bản cũ lẫn bản mới.
export type Brain = { frame: any; pointer(x: number, y: number, t: number): void; button(b: string, down: boolean): void; demo(d: string): void; force(w: string): void; wheel(n: number): void; shape(s: string): void; step(dt: number): any; room(b: any): void };
export interface Scene { name: string; group: string; /** giây chạy trước khi chụp */ pre: number; /** giây chụp */ sec: number; start?(b: Brain): void; /** gọi ở mỗi khung chụp, t giây kể từ lúc bắt đầu chụp */ during?(b: Brain, t: number, was: number): void; path?(t: number): [number, number]; sleepSec?: number; /** mép trên màn hình nằm ngay trên con trỏ */ edge?: boolean }
const X = 2000, Y = 1500;
export const HOME = [X, Y] as const;
const DIRS = ["phai", "phai-xuong", "xuong", "trai-xuong", "trai", "trai-len", "len", "phai-len"];
const line = (deg: number, v: number) => (t: number): [number, number] => [X + Math.cos(deg) * v * t, Y + Math.sin(deg) * v * t];
const demo = (d: string) => (b: Brain) => b.demo(d), whim = (w: string) => (b: Brain) => b.force(w);
export const SCENES: Scene[] = [
  ...DIRS.map((n, i) => ({ name: `di-${n}`, group: "di", /** mèo có lúc ngồi nhìn theo một quãng rồi mới đi */ pre: 3.6, sec: 1, path: line((i * Math.PI) / 4, 110) })),
  ...DIRS.map((n, i) => ({ name: `chay-${n}`, group: "chay", pre: 0.9, sec: 0.5, path: line((i * Math.PI) / 4, 900) })),
  { name: "nuoc-kieu", group: "chay", pre: 1.2, sec: 0.6, path: line(0, 260) },
  { name: "quay-dau", group: "re", pre: 1, sec: 1, path: (t) => [X + (t < 1.1 ? t * 260 : 286 - (t - 1.1) * 260), Y] },
  { name: "vong-tron", group: "re", pre: 1, sec: 2.2, path: (t) => [X + Math.cos(t * 2.8) * 130, Y + Math.sin(t * 2.8) * 90] },
  { name: "dung-gap", group: "re", pre: 0.8, sec: 0.8, path: (t) => [X + Math.min(t, 0.85) * 900, Y] },
  { name: "dung-yen", group: "viec", pre: 2.5, sec: 2 },
  { name: "nhin-quanh", group: "viec", pre: 1.5, sec: 2.4, start: whim("gaze") }, { name: "chai-chuot", group: "viec", pre: 1.5, sec: 3, start: whim("groom") },
  { name: "vuon-vai", group: "viec", pre: 1.5, sec: 2.2, start: whim("stretch") }, { name: "rinh-vo", group: "viec", pre: 1.5, sec: 2.3, start: whim("stalk") },
  { name: "danh-hoi", group: "viec", pre: 1.5, sec: 1.9, start: whim("sniff") }, { name: "co-dui", group: "viec", pre: 1.5, sec: 2.6, start: whim("nuzzle") }, { name: "ngap", group: "viec", pre: 1.5, sec: 1.7, start: whim("yawn") },
  { name: "bam-trai", group: "bam", pre: 1.5, sec: 0.5, start: demo("left") }, { name: "bam-phai", group: "bam", pre: 1.5, sec: 0.5, start: demo("right") }, { name: "bam-giua", group: "bam", pre: 1.5, sec: 0.6, start: demo("middle") },
  // những lúc bấm hay gặp nhất: vừa tới nơi còn đứng, đang chạy, bấm dồn; kéo một vật đi
  { name: "bam-dung", group: "bam", pre: 0.9, sec: 0.5, path: (t) => [X + Math.min(t, 0.4) * 500, Y], start: demo("left") }, { name: "bam-dung-phai", group: "bam", pre: 0.9, sec: 0.5, path: (t) => [X + Math.min(t, 0.4) * 500, Y], start: demo("right") }, { name: "bam-dung-giua", group: "bam", pre: 0.9, sec: 0.6, path: (t) => [X + Math.min(t, 0.4) * 500, Y], start: demo("middle") },
  { name: "bam-mep-tren", group: "bam", pre: 2.2, sec: 0.5, edge: true, start: demo("left") },
  { name: "bam-ben-trai", group: "bam", pre: 1.1, sec: 0.5, path: (t) => [X - Math.min(t, 0.4) * 500, Y], start: demo("left") },
  // chuột đi mỗi hướng một đoạn, dừng là bấm ngay: con vật phải vỗ từ phía sau, không chạy sang bên kia
  ...DIRS.map((n, i) => ({ name: `toi-bam-${n}`, group: "toi-bam", pre: 0.9, sec: 0.9, path: (t: number): [number, number] => [X + Math.cos((i * Math.PI) / 4) * Math.min(t, 0.45) * 700, Y + Math.sin((i * Math.PI) / 4) * Math.min(t, 0.45) * 700], start: demo("left") })),
  { name: "bam-chay", group: "bam", pre: 1, sec: 0.6, path: line(0, 520), start: demo("left") }, { name: "bam-don", group: "bam", pre: 1.5, sec: 1, during: (b, t, was) => { for (const q of [0, 0.17, 0.34, 0.51]) if (was < q && t >= q) b.demo("left"); } },
  { name: "keo-di", group: "viec2", pre: 0.3, sec: 1.6, path: (t) => [X + Math.max(0, t - 0.3) * 150, Y], start: (b) => b.button("left", true) },
  { name: "toi-roi-ngoi", group: "viec", pre: 0.1, sec: 2.8, path: (t) => [X + Math.min(t, 0.5) * 700, Y] }, { name: "toi-ben-trai", group: "viec", pre: 0.1, sec: 2.8, path: (t) => [X - Math.min(t, 0.5) * 700, Y] },
  { name: "keo", group: "viec2", pre: 1.5, sec: 1.6, start: demo("grip") }, { name: "giu", group: "viec2", pre: 1.5, sec: 1.8, start: demo("charge") }, { name: "cuon", group: "viec2", pre: 1.5, sec: 1.8, start: demo("scroll") },
  { name: "cho-may", group: "viec2", pre: 1.5, sec: 1.8, start: demo("load") }, { name: "am-luong", group: "viec2", pre: 1.5, sec: 1.4, start: demo("roar") }, { name: "lac-nhe", group: "viec2", pre: 1.5, sec: 2.7, start: demo("purr") },
  { name: "lac-manh", group: "viec2", pre: 1.5, sec: 3.6, start: demo("dizzy") }, { name: "nam-nghi", group: "ngu", pre: 7, sec: 2.4, sleepSec: 10 }, { name: "ngu", group: "ngu", pre: 1.5, sec: 4, start: demo("sleep") },
  { name: "tinh-day", group: "ngu", pre: 14, sec: 1.8, sleepSec: 10, start: (b) => b.pointer(X + 12, Y + 6, 99_000) },
];
/** chạy một cảnh ở nhịp hz; gọi `each` ở mỗi khung sau phần chạy đà */
export function play(s: Scene, make: (o: any) => Brain, step: (f: any) => void, each: (i: number, n: number, f: any) => void, hz = 60, kind = "cat", scale = 1): void {
  let q = 11; const rand = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const b = make({ scale, sleepSec: s.sleepSec ?? 300, mode: "follow", calm: false, kind, rand }); b.room({ x: 0, y: s.edge ? Y - 5 : 0, width: 9000, height: 9000 }); b.pointer(X, Y, 0);
  const pre = Math.round(s.pre * hz), n = Math.round(s.sec * hz);
  // tới chỗ và đứng yên trước đã
  for (let i = 0; i < hz * 1.5; i++) step(b.step(1 / hz));
  for (let i = 0; i < pre + n; i++) {
    if (i === pre) s.start?.(b);
    if (s.path) { const [x, y] = s.path(i / hz); b.pointer(Math.round(x), Math.round(y), 2000 + (i * 1000) / hz); }
    if (i >= pre) s.during?.(b, (i - pre) / hz, i === pre ? -1 : (i - pre - 1) / hz); const f = b.step(1 / hz); step(f); if (i >= pre) each(i - pre, n, f);
  }
}
