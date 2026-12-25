import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CURSOR_NAMES, cursorBytes, cursorFile } from "../../core/symbi/cursor-art";
import type { SymbiEnergy } from "../../core/symbi/types";

/** đổi nét vẽ con trỏ thì tăng số này để máy đã có tệp cũ vẽ lại */
const ART = 1;
const nap = () => new Promise<void>((r) => setImmediate(r));

let tail: Promise<unknown> = Promise.resolve();
/**
 * Vẽ bộ con trỏ ra đĩa (một lần cho mỗi cỡ và màu), nhường nhịp giữa các tệp để không khựng app. Trả thư mục, hoặc null khi đã có yêu cầu mới hơn.
 * Mỗi lúc chỉ một lượt vẽ: hai lượt chồng nhau sẽ xóa thư mục của nhau.
 */
export function ensureCursors(root: string, size: number, energy: SymbiEnergy, stale: () => boolean = () => false): Promise<string | null> {
  const run = tail.then(() => draw(root, size, energy, stale));
  tail = run.catch(() => { /* lượt sau vẫn chạy */ });
  return run;
}
async function draw(root: string, size: number, energy: SymbiEnergy, stale: () => boolean): Promise<string | null> {
  if (stale()) return null;
  const base = join(root, "cursors"), name = `v${ART}-${size}-${energy}`, dir = join(base, name), done = join(dir, "ok");
  if (existsSync(done)) return dir;
  mkdirSync(dir, { recursive: true });
  for (const n of CURSOR_NAMES) { writeFileSync(join(dir, cursorFile(n)), cursorBytes(n, size, energy)); await nap(); if (stale()) return null; }
  writeFileSync(done, "");
  // chỉ giữ bộ đang dùng
  for (const d of readdirSync(base)) if (d !== name && /^v\d+-\d+-[a-z]+$/.test(d)) try { rmSync(join(base, d), { recursive: true, force: true }); } catch { /* đang bị giữ: lần sau dọn */ }
  return dir;
}
