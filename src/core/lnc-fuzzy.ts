/**
 * Launcher (M8, 12.1): tìm mờ cho danh sách NHỎ (ứng dụng, lệnh, ghi chú…). Thuần.
 * Dựa trên `score` có sẵn (đầu từ, chứa, dãy con) rồi thêm: chữ cái đầu ("vsc" → "Visual Studio Code") và gõ sai một chữ ("chorme" → "Chrome").
 * Danh sách lớn (chỉ mục tệp) dùng searchEntries (scoreFolded) cho nhanh, không qua đây.
 */
import { fold, scoreFolded } from "./launcher";

/** Khoảng cách Damerau-Levenshtein bị chặn trên (trả max+1 nếu vượt). */
export function boundedDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [];
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, (prev2[j - 2] ?? Infinity) + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2.length = 0; prev2.push(...prev);
    prev = cur;
  }
  return prev[b.length]!;
}

/** `q` ghép được từ phần đầu của các từ LIỀN NHAU kể từ từ đầu tiên (mỗi từ góp ít nhất một chữ)? */
function isHeadChain(words: readonly string[], q: string, i = 0, at = 0): boolean {
  if (at === q.length) return true;
  const w = words[i];
  if (!w) return false;
  let n = 0;
  while (n < w.length && at + n < q.length && w[n] === q[at + n]) n++;
  for (; n > 0; n--) if (isHeadChain(words, q, i + 1, at + n)) return true;
  return false;
}

/** Điểm 0..100 (0 = không khớp). `name`, `query` chưa fold. */
export function fuzzyScore(name: string, query: string): number {
  const n = fold(name), q = fold(query).trim();
  return fuzzyScoreFolded(n, q);
}

export function fuzzyScoreFolded(n: string, q: string): number {
  if (!q) return 1;
  const base = scoreFolded(n, q);
  if (base >= 30) return base;
  if (q.includes(" ")) return base;
  const words = n.split(/[\s._\-()[\]]+/).filter(Boolean);
  // Chữ đầu của các từ liền nhau: "vsc", "vscode" → visual studio code; "gc" → google chrome; "7zip" → 7-Zip; "taskman" → Task Manager.
  if (q.length >= 2 && words.length >= 2 && isHeadChain(words, q)) return Math.max(base, 55);
  // Gõ sai/nhầm thứ tự một chữ ở đầu một từ (≥ 4 chữ).
  if (q.length >= 4) {
    const max = q.length >= 8 ? 2 : 1;
    for (const w of words) {
      const head = w.slice(0, q.length);
      if (head.length >= q.length - 1 && boundedDistance(head, q, max) <= max) return Math.max(base, 30);
    }
  }
  return base;
}
