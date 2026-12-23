import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Thư mục/workspace đang mở trong các cửa sổ VS Code (và IDE cùng họ), đọc từ storage.json của chính IDE. Chỉ đọc. */
const APPDATA_DIR: Record<string, string> = { "code.exe": "Code", "code - insiders.exe": "Code - Insiders", "cursor.exe": "Cursor", "windsurf.exe": "Windsurf", "vscodium.exe": "VSCodium", "codium.exe": "VSCodium" };

function uriToPath(u: unknown): string | null {
  if (typeof u !== "string" || !/^file:\/\/\//i.test(u)) return null;
  try { return decodeURIComponent(u.slice(8)).replace(/\//g, "\\").replace(/\\+$/, ""); } catch { return null; }
}

export function parseIdeFolders(raw: string): string[] {
  let j: { windowsState?: { lastActiveWindow?: unknown; openedWindows?: unknown } };
  try { j = JSON.parse(raw); } catch { return []; }
  const ws = j?.windowsState;
  const all = [...(Array.isArray(ws?.openedWindows) ? ws.openedWindows : []), ws?.lastActiveWindow] as Array<{ folder?: unknown; workspaceIdentifier?: { configURIPath?: unknown } } | undefined>;
  const out = new Map<string, string>();
  for (const w of all) {
    const p = uriToPath(w?.folder) ?? uriToPath(w?.workspaceIdentifier?.configURIPath);
    if (p && !out.has(p.toLowerCase())) out.set(p.toLowerCase(), p);
  }
  return [...out.values()];
}

/** Thư mục đang mở chứa `cwd` (tiền tố dài nhất, đúng ranh giới thư mục). */
export function workspaceOf(cwd: string | undefined, folders: readonly string[]): string | undefined {
  if (!cwd) return undefined;
  const c = cwd.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return folders.filter((f) => { const x = f.toLowerCase(); return c === x || c.startsWith(x + "\\"); }).sort((a, b) => b.length - a.length)[0];
}

/** Tên hiện trên tiêu đề cửa sổ của một thư mục/workspace. */
export const rootNameOf = (p: string): string => (p.split("\\").pop() ?? p).replace(/\.code-workspace$/i, "");

export async function readIdeFolders(exes: Iterable<string>, appData = process.env.APPDATA ?? ""): Promise<string[]> {
  if (!appData) return [];
  const dirs = new Set([...exes].map((e) => APPDATA_DIR[e]).filter((d): d is string => !!d));
  const lists = await Promise.all([...dirs].map((d) => readFile(join(appData, d, "User", "globalStorage", "storage.json"), "utf8").then(parseIdeFolders, () => [])));
  return lists.flat();
}
