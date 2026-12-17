// Tạm thời: chỉ PRNG. Hợp đồng nguồn (P20) viết ở bước sau.
/** PRNG có hạt giống (mulberry32): lỗi tìm được tái hiện được bằng cùng seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
