// Thư viện kiểm thử thuộc tính (property-based) tự viết, KHÔNG phụ thuộc npm (M11, Prompt 15.1).
// Prompt gợi ý fast-check; dự án không thêm phụ thuộc nếu chưa được duyệt nên đây là bản gọn đủ dùng:
//   - bộ sinh số ngẫu nhiên có hạt giống (mulberry32) → chạy lại được: QA_SEED=123 npx vitest run ...
//   - các bộ sinh (gen.*) kết hợp được; forAll chạy N lần và in HẠT GIỐNG + ví dụ phản chứng đã co nhỏ (shrink) khi thất bại
//   - QA_RUNS đổi số lần chạy (mặc định 100; CI có thể tăng).
// Không import electron/fs; dùng được trong mọi test.

export type Rng = { next(): number; int(min: number, max: number): number; bool(p?: number): boolean; pick<T>(a: readonly T[]): T; seed: number };

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    seed,
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    bool: (p = 0.5) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

/** Một bộ sinh: tạo giá trị từ rng + (tùy chọn) đề xuất các giá trị "nhỏ hơn" để co nhỏ ví dụ phản chứng. */
export interface Gen<T> { gen(r: Rng, size: number): T; shrink?(v: T): T[] }

const mk = <T>(gen: Gen<T>["gen"], shrink?: Gen<T>["shrink"]): Gen<T> => ({ gen, shrink });

export const g = {
  int: (min = 0, max = 100): Gen<number> =>
    mk((r) => r.int(min, max), (v) => { const out: number[] = []; if (v !== min) out.push(min); const h = Math.trunc((v + min) / 2); if (h !== v && h !== min) out.push(h); return out; }),
  bool: (): Gen<boolean> => mk((r) => r.bool(), (v) => (v ? [false] : [])),
  oneOf: <T>(...vals: T[]): Gen<T> => mk((r) => r.pick(vals)),
  const: <T>(v: T): Gen<T> => mk(() => v),
  /** Chuỗi từ bảng ký tự cho trước (mặc định chữ + số + khoảng trắng + vài ký tự tiếng Việt). */
  string: (maxLen = 24, alphabet = "abcdefghijklmnopqrstuvwxyz0123456789 _-.,:;!?ăâđêôơưÁẠỆỒ"): Gen<string> =>
    mk((r, size) => { const n = r.int(0, Math.min(maxLen, size + 1)); let s = ""; for (let i = 0; i < n; i++) s += alphabet[r.int(0, alphabet.length - 1)]; return s; },
      (v) => (v.length ? [v.slice(0, Math.floor(v.length / 2)), v.slice(1)] : [])),
  array: <T>(item: Gen<T>, minLen = 0, maxLen = 20): Gen<T[]> =>
    mk((r, size) => { const n = r.int(minLen, Math.max(minLen, Math.min(maxLen, size))); return Array.from({ length: n }, () => item.gen(r, size)); },
      (v) => {
        const out: T[][] = [];
        if (v.length > minLen) { out.push(v.slice(0, Math.max(minLen, Math.floor(v.length / 2)))); out.push(v.slice(1)); out.push(v.slice(0, -1)); }
        v.forEach((x, i) => (item.shrink?.(x) ?? []).slice(0, 2).forEach((s) => { const c = v.slice(); c[i] = s; out.push(c); }));
        return out;
      }),
  record: <T extends Record<string, unknown>>(shape: { [K in keyof T]: Gen<T[K]> }): Gen<T> =>
    mk((r, size) => { const o: Record<string, unknown> = {}; for (const k of Object.keys(shape)) o[k] = (shape as Record<string, Gen<unknown>>)[k].gen(r, size); return o as T; },
      (v) => {
        const out: T[] = [];
        for (const k of Object.keys(shape)) for (const s of ((shape as Record<string, Gen<unknown>>)[k].shrink?.(v[k]) ?? []).slice(0, 2)) out.push({ ...v, [k]: s });
        return out;
      }),
  map: <A, B>(a: Gen<A>, f: (x: A) => B): Gen<B> => mk((r, size) => f(a.gen(r, size))),
  /** Tráo thứ tự (Fisher–Yates có hạt giống) — dùng cho bất biến "kết quả không phụ thuộc thứ tự đầu vào". */
  shuffle: <T>(arr: readonly T[], r: Rng): T[] => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = r.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; },
};

export interface ForAllOptions { runs?: number; seed?: number; maxShrink?: number; name?: string }

export function envSeed(): number | undefined { const s = process.env.QA_SEED; return s ? Number(s) : undefined; }
export function envRuns(def = 100): number { const s = Number(process.env.QA_RUNS); return Number.isFinite(s) && s > 0 ? s : def; }

/** Chạy `prop` với `runs` ví dụ ngẫu nhiên. `prop` trả false hoặc ném lỗi = thất bại → co nhỏ rồi ném Error kèm hạt giống. */
export function forAll<T>(gen: Gen<T>, prop: (v: T) => boolean | void | Promise<boolean | void>, opts: ForAllOptions = {}): Promise<void> {
  return (async () => {
    const runs = opts.runs ?? envRuns();
    const seed0 = opts.seed ?? envSeed() ?? (Date.now() & 0x7fffffff);
    const fails = async (v: T): Promise<string | null> => {
      try { const ok = await prop(v); return ok === false ? "trả về false" : null; } catch (e) { return e instanceof Error ? e.message : String(e); }
    };
    for (let i = 0; i < runs; i++) {
      const seed = (seed0 + i * 7919) >>> 0;
      const rng = makeRng(seed);
      const v = gen.gen(rng, 1 + Math.floor((i / runs) * 40));
      const why = await fails(v);
      if (why === null) continue;
      let cur = v, curWhy = why, budget = opts.maxShrink ?? 200;
      for (let improved = true; improved && budget > 0;) {
        improved = false;
        for (const cand of gen.shrink?.(cur) ?? []) {
          if (budget-- <= 0) break;
          const w = await fails(cand);
          if (w !== null) { cur = cand; curWhy = w; improved = true; break; }
        }
      }
      let shown: string; try { shown = JSON.stringify(cur); } catch { shown = String(cur); }
      if (shown.length > 600) shown = shown.slice(0, 600) + "…";
      throw new Error(`${opts.name ?? "thuộc tính"} thất bại (QA_SEED=${seed0}, lần ${i + 1}/${runs}, hạt ${seed}): ${curWhy}\nví dụ phản chứng (đã co nhỏ): ${shown}`);
    }
  })();
}
