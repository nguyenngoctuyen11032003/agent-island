import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { SPOOL_FILE } from "./paths";
import type { HookEnvelope } from "../adapters/hooks";

/** Trần kích thước một file spool. hook/hook.js dùng cùng giá trị: vượt trần thì xoay sang spool.old.ndjson. */
export const SPOOL_MAX_BYTES = 4 * 1024 * 1024;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Đọc tối đa SPOOL_MAX_BYTES cuối của file (sự kiện mới nhất); bỏ dòng đầu bị cắt dở. */
function readTail(file: string): string {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    if (size <= SPOOL_MAX_BYTES) return readFileSync(fd, "utf8");
    const buf = Buffer.alloc(SPOOL_MAX_BYTES);
    readSync(fd, buf, 0, SPOOL_MAX_BYTES, size - SPOOL_MAX_BYTES);
    const text = buf.toString("utf8");
    return text.slice(text.indexOf("\n") + 1);
  } finally {
    closeSync(fd);
  }
}

function parse(text: string, out: HookEnvelope[]) {
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const v: unknown = JSON.parse(line);
      if (isObj(v) && (v.payload === undefined || isObj(v.payload))) out.push(v as unknown as HookEnvelope);
    } catch { /* dòng hỏng: bỏ qua */ }
  }
}

/**
 * Đọc lại spool KHI APP ĐANG CHẠY (hook gặp timeout/lỗi khi main bận thì ghi spool) và áp dụng từng sự kiện. Trả về số sự kiện.
 * Sự kiện trùng với bản server đã nhận được reducer bỏ qua (khóa `seen`).
 */
export function drainSpoolInto(apply: (env: HookEnvelope) => void, file = SPOOL_FILE): number {
  const envs = drainSpool(file);
  for (const env of envs) { try { apply(env); } catch { /* một sự kiện hỏng không làm mất các sự kiện sau */ } }
  return envs.length;
}

/**
 * Đọc spool để bù sự kiện bỏ lỡ lúc app tắt, rồi xóa.
 * Thứ tự: spool.old (bản xoay vòng) → .reading (sót lại nếu lần trước sập) → spool hiện tại.
 * Đổi tên trước khi đọc để hook mới vẫn ghi được vào file mới; không bao giờ ghi đè .reading còn sót.
 */
export function drainSpool(file = SPOOL_FILE): HookEnvelope[] {
  const old = join(dirname(file), "spool.old.ndjson");
  const leftover = file + ".reading";
  const out: HookEnvelope[] = [];
  for (const src of [old, leftover]) {
    if (!existsSync(src)) continue;
    try { parse(readTail(src), out); } catch { /* không đọc được: bỏ */ }
    rmSync(src, { force: true });
  }
  if (existsSync(file)) {
    try {
      renameSync(file, leftover);
      parse(readTail(leftover), out);
      rmSync(leftover, { force: true });
    } catch { /* hook đang giữ file: lần khởi động sau đọc tiếp */ }
  }
  // ts hỏng xếp cuối, giữ thứ tự ghi (sort của JS ổn định).
  const key = (e: HookEnvelope) => (typeof e.ts === "number" && Number.isFinite(e.ts) ? e.ts : Infinity);
  return out.sort((a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)));
}
