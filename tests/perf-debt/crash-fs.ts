// Giả lập MẤT ĐIỆN cho kho ghi qua safe-fs: ở thao tác ghi thứ k (ghi/đổi tên/xóa/chép) tiến trình "chết" — thao tác đó không xảy ra
// (hoặc, với `tear`, chỉ ghi được NỬA nội dung rồi chết) và mọi thao tác ghi sau đó đều ném (không dọn dẹp được gì, như sau khi cắt điện thật).
import { nodeOps, type SafeFsOps } from "../../src/main/safe-fs";

export class PowerLoss extends Error { constructor() { super("mất điện (giả lập)"); this.name = "PowerLoss"; } }

export interface CrashFs { ops: SafeFsOps; writes(): number; crashed(): boolean }

export function crashAt(k: number, tear = false, base: SafeFsOps = nodeOps): CrashFs {
  let n = 0, dead = false;
  const gate = (): boolean => { if (dead) throw new PowerLoss(); n++; return n === k; };
  const die = (): never => { dead = true; throw new PowerLoss(); };
  const ops: SafeFsOps = {
    ...base,
    writeFileSync: (p, d, o) => {
      if (gate()) { if (tear) base.writeFileSync(p, String(d).slice(0, Math.max(1, Math.floor(String(d).length / 2)))); die(); }
      base.writeFileSync(p, d, o);
    },
    renameSync: (a, b) => { if (gate()) die(); base.renameSync(a, b); },
    unlinkSync: (p) => { if (gate()) die(); base.unlinkSync(p); },
    copyFileSync: (a, b) => { if (gate()) die(); base.copyFileSync!(a, b); },
  };
  return { ops, writes: () => n, crashed: () => dead };
}

/** Chạy `attempt(fs)` với điểm chết k = 1, 2, … (mỗi k hai kiểu: sạch và nửa-ghi) cho tới khi một lần chạy KHÔNG còn chết; gọi `after(k, tear)` sau mỗi lần để kiểm. */
export function forEachCrashPoint(setup: () => void, attempt: (fs: SafeFsOps) => void, after: (k: number, tear: boolean) => void, max = 40): number {
  let points = 0;
  for (let k = 1; k <= max; k++) {
    let survived = false;
    for (const tear of [false, true]) {
      setup();
      const c = crashAt(k, tear);
      try { attempt(c.ops); } catch (e) { if (!(e instanceof PowerLoss) && !c.crashed()) { /* lỗi ghi thường: store báo lỗi, vẫn phải còn bản cũ */ } }
      if (!c.crashed()) survived = true; else points++;
      after(k, tear);
    }
    if (survived) return points;
  }
  throw new Error("không bao giờ hết điểm chết: kiểm tra vòng lặp");
}
