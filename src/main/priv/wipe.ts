/**
 * "Xóa toàn bộ dữ liệu của tôi". An toàn trước hết:
 *  - `wipe` BẮT BUỘC `confirm === true` (đúng giá trị boolean true).
 *  - Chỉ xóa BÊN TRONG thư mục dữ liệu của app: từ chối nếu thư mục đó là thư mục nhà/tổ tiên/gốc ổ đĩa/`~/.claude`/`~/.codex`
 *    (AGENT_ISLAND_HOME đặt sai không được làm mất dữ liệu người dùng), hoặc không có dấu hiệu là thư mục của app.
 *  - Không đi theo liên kết/junction: gặp liên kết chỉ GỠ liên kết, đích không bị đụng. Mỗi lần xuống thư mục con đều kiểm `realpath`
 *    còn nằm trong thư mục dữ liệu thật.
 *  - Giữ lại script hook (`hook.js`, `hook.ps1`…) vì ~/.claude, ~/.codex của người dùng đang trỏ tới; KHÔNG sửa ~/.claude, ~/.codex.
 *  - Ghi chú, ảnh chụp, tệp trên Kệ và mọi thứ ngoài thư mục dữ liệu không bị đụng (`wipePreview` liệt kê riêng).
 * Không import electron; `fs` truyền vào.
 */
import { basename, join } from "node:path";
import type { PrivWipeResult } from "../../core/m10-types";
import { classifyData, dataDirProblem, externalLocations, isInside, type ExternalSnapshot, type PrivDataItemX } from "../../core/priv-data";
import { dataInventory, type PrivEnv } from "./inventory";
import type { PrivFs } from "./fs";

/** Kho bí mật trong bộ nhớ (nếu có) cần xóa theo. Các tệp bí mật mã hóa nằm trong thư mục dữ liệu nên đã bị xóa cùng. */
export interface WipeSecretStore { clearAll(): void | Promise<void> }

const SENTINELS = ["config.json", "token", "spool.ndjson", "sessions.json", "hook.js", "tasks.json", "focus.json"];

/** Thư mục này trông như thư mục dữ liệu của Agent Island (tránh xóa nhầm một thư mục bất kỳ khi biến môi trường sai). */
function looksLikeAppDir(env: PrivEnv): boolean {
  if (basename(env.dataDir).toLowerCase() === ".agent-island") return true;
  return SENTINELS.some((n) => env.fs.lstat(join(env.dataDir, n)) !== null);
}

export function wipeProblem(env: PrivEnv): string | null {
  const prob = dataDirProblem(env.dataDir, env.home, [env.claudeDir ?? join(env.home, ".claude"), env.codexDir ?? join(env.home, ".codex")]);
  if (prob) return prob;
  const real = env.fs.realpath(env.dataDir);
  if (!real) return null; // chưa có thư mục: không có gì để xóa
  const prob2 = dataDirProblem(real, env.fs.realpath(env.home) ?? env.home, [env.claudeDir ?? join(env.home, ".claude"), env.codexDir ?? join(env.home, ".codex")]);
  if (prob2) return prob2;
  if (!looksLikeAppDir(env)) return "not-app-dir";
  return null;
}

/** Xem trước CHÍNH XÁC những gì sẽ xóa (action "delete"), giữ lại ("keep") và không đụng ("elsewhere"). */
export function wipePreview(env: PrivEnv, snapshot: ExternalSnapshot = {}): PrivDataItemX[] {
  if (wipeProblem(env)) return [];
  const inv = dataInventory(env).map((i) => ({ ...i }));
  const ext = externalLocations(snapshot, env.home, env.dataDir, env.claudeDir ?? join(env.home, ".claude"), env.codexDir ?? join(env.home, ".codex"));
  return [...inv, ...ext];
}

interface Acc { removed: number; bytes: number; failed: number }

function removeLink(fs: PrivFs, p: string): boolean {
  try { fs.unlink(p); return true; } catch { /* junction/thư mục liên kết trên Windows */ }
  try { fs.rmdir(p); return true; } catch { return false; }
}

function removeTree(fs: PrivFs, realRoot: string, p: string, acc: Acc, depth = 0): void {
  const st = fs.lstat(p);
  if (!st) return;
  if (st.isSymlink) { if (removeLink(fs, p)) acc.removed++; else acc.failed++; return; } // gỡ liên kết, KHÔNG đụng đích
  if (st.isDirectory) {
    const real = fs.realpath(p);
    if (!real || !isInside(realRoot, real, true) || depth > 40) { acc.failed++; return; } // thoát khỏi thư mục dữ liệu: dừng
    let names: string[] = [];
    try { names = fs.readdir(p); } catch { acc.failed++; return; }
    for (const n of names) removeTree(fs, realRoot, join(p, n), acc, depth + 1);
    try { fs.rmdir(p); acc.removed++; } catch { acc.failed++; }
    return;
  }
  const parentReal = fs.realpath(join(p, ".."));
  if (!parentReal || !isInside(realRoot, parentReal, true)) { acc.failed++; return; }
  try { fs.unlink(p); acc.removed++; acc.bytes += st.size; } catch { acc.failed++; }
}

export interface WipeOptions { confirm: unknown; secretStore?: WipeSecretStore }
export interface WipeResultX extends PrivWipeResult { kept: number; failed: number }

/** Xóa. `confirm` phải đúng là `true`. Trả `restart: true` khi đã xóa (app cần khởi động lại để dùng lại). */
export async function wipeData(env: PrivEnv, o: WipeOptions): Promise<WipeResultX> {
  const none = (error: string): WipeResultX => ({ ok: false, removed: 0, bytes: 0, restart: false, kept: 0, failed: 0, error });
  if (o.confirm !== true) return none("confirm-required");
  const prob = wipeProblem(env);
  if (prob) return none(prob);
  const realRoot = env.fs.realpath(env.dataDir);
  if (!realRoot) return { ok: true, removed: 0, bytes: 0, restart: false, kept: 0, failed: 0 };
  const acc: Acc = { removed: 0, bytes: 0, failed: 0 };
  let kept = 0;
  let names: string[] = [];
  try { names = env.fs.readdir(env.dataDir); } catch { return none("read-failed"); }
  for (const name of names) {
    const abs = join(env.dataDir, name);
    const st = env.fs.lstat(abs);
    if (!st) continue;
    if (classifyData(name, st.isDirectory).keep) { kept++; continue; }
    removeTree(env.fs, realRoot, abs, acc);
  }
  try { await o.secretStore?.clearAll(); } catch { acc.failed++; }
  return { ok: acc.failed === 0, removed: acc.removed, bytes: acc.bytes, restart: true, kept, failed: acc.failed, ...(acc.failed ? { error: "partial" } : {}) };
}


