// Bộ sinh số ngẫu nhiên có hạt giống (mulberry32), cùng thuật toán với tests/qa/_pbt: tải mô phỏng của soak chạy lại được.
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { seed, next, int: (min, max) => min + Math.floor(next() * (max - min + 1)), bool: (p = 0.5) => next() < p, pick: (arr) => arr[Math.floor(next() * arr.length)] };
}
