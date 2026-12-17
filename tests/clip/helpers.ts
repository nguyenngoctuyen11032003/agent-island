import { DEFAULT_CLIP_SETTINGS, type ClipSettings } from "../../src/core/m8-types";
import type { ClipFs } from "../../src/main/clip/persist";
import type { SecretBox } from "../../src/main/clip/types";

/** fs trong bộ nhớ; `files` lộ ra để kiểm tra "có bản rõ trên đĩa không". */
export function memFs() {
  const files = new Map<string, Buffer>();
  const writes: string[] = [];
  const fs: ClipFs = {
    read: (p) => files.get(p) ?? null,
    writeAtomic: (p, data) => { writes.push(p); files.set(p, Buffer.from(data)); },
    remove: (p) => { files.delete(p); },
  };
  return { fs, files, writes };
}

/** Hộp "mã hóa" giả: XOR + tiền tố, đủ để chứng minh nội dung không nằm dạng rõ trên đĩa. */
export function fakeBox(available = true): SecretBox & { on: boolean } {
  const box = {
    on: available,
    available: () => box.on,
    encrypt: (s: string) => { if (!box.on) throw new Error("không khả dụng"); const b = Buffer.from(s, "utf8"); return Buffer.concat([Buffer.from("ENC1"), Buffer.from(b.map((x) => x ^ 0x5a))]); },
    decrypt: (b: Buffer) => { if (b.subarray(0, 4).toString() !== "ENC1") throw new Error("sai khóa"); return Buffer.from(b.subarray(4).map((x) => x ^ 0x5a)).toString("utf8"); },
  };
  return box;
}

export function clock(start = 1_700_000_000_000) {
  let t = start;
  return { now: () => t, tick: (ms: number) => { t += ms; } };
}

/** Hẹn giờ giả: chạy tay bằng run(). */
export function fakeTimers() {
  let id = 0;
  const q = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => { q.set(++id, { fn, ms }); return id; },
    clearTimer: (h: unknown) => { q.delete(h as number); },
    pending: () => q.size,
    run: () => { const all = [...q.entries()]; q.clear(); for (const [, v] of all) v.fn(); },
    delays: () => [...q.values()].map((v) => v.ms),
  };
}

export const settings = (over: Partial<ClipSettings> = {}): ClipSettings => ({ ...DEFAULT_CLIP_SETTINGS, enabled: true, ...over });
