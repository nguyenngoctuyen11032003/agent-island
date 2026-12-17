import { execFile } from "node:child_process";
import { promises as fsp } from "node:fs";
import { win32 } from "node:path";
const join = win32.join;

/**
 * Quét thư viện game (Steam, Epic, Xbox, GOG) cho hồ sơ "Chơi game": trả danh sách THƯ MỤC GỐC đã chuẩn hóa
 * (chữ thường, dấu gạch chéo xuôi, không dấu / cuối); `exeInLibraries(path, libs)` kiểm một exe có nằm trong đó không.
 * Chỉ ĐỌC (file và registry qua reg.exe query), lỗi thì bỏ qua êm. Electron-free; fs và registry tiêm được để test.
 * Cache: quét lại tối đa mỗi 10 phút hoặc khi gọi refresh().
 */

// ---------------------------------------------------------------- Chuẩn hóa và so khớp (hàm thuần)

/** Chuẩn hóa đường dẫn để so sánh: chữ thường, "/" thay "\", bỏ "\\?\", bỏ nháy, gộp "//", bỏ "/" cuối. */
export function normalizePath(p: string): string {
  let s = p.trim().replace(/^"+|"+$/g, "").replace(/^\\\\\?\\/, "");
  s = s.replace(/\\/g, "/").replace(/(?!^)\/{2,}/g, "/").toLowerCase();
  while (s.length > 1 && s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

/** exe (đường dẫn đầy đủ) nằm trong một thư viện? libs đã chuẩn hóa. Rỗng thì false. */
export function exeInLibraries(path: string, libs: readonly string[]): boolean {
  if (!path) return false;
  const p = normalizePath(path);
  if (!p) return false;
  return libs.some((l) => l.length > 0 && p.startsWith(l + "/"));
}

// ---------------------------------------------------------------- Phân tích VDF của Steam

export type VdfNode = { [k: string]: string | VdfNode };

/** VDF tối thiểu: chuỗi trong nháy kép (có \\ \" \n \t), khối { }. Hỏng thì trả phần đã đọc được. */
export function parseVdf(text: string): VdfNode {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "{" || c === "}") { tokens.push(c); i++; continue; }
    if (c === '"') {
      let s = ""; i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\" && i + 1 < text.length) {
          const n = text[i + 1]!;
          s += n === "n" ? "\n" : n === "t" ? "\t" : n; i += 2;
        } else { s += text[i]; i++; }
      }
      i++; tokens.push("S" + s); continue;
    }
    i++;
  }
  let pos = 0;
  const block = (depth: number): VdfNode => {
    const o: VdfNode = {};
    while (pos < tokens.length) {
      const t = tokens[pos]!;
      if (t === "}") { pos++; return o; }
      if (t === "{") { pos++; continue; }
      pos++;
      const key = t.slice(1);
      const nxt = tokens[pos];
      if (nxt === "{") { pos++; o[key] = depth < 16 ? block(depth + 1) : {}; }
      else if (nxt !== undefined && nxt.startsWith("S")) { o[key] = nxt.slice(1); pos++; }
    }
    return o;
  };
  return block(0);
}

/** Các thư mục thư viện Steam trong libraryfolders.vdf (định dạng mới: "path" trong khối; cũ: "1" "D:\\Lib"). */
export function parseSteamLibraryFolders(vdf: string): string[] {
  const root = parseVdf(vdf);
  const lf = (root["libraryfolders"] ?? root["LibraryFolders"]) as VdfNode | string | undefined;
  if (!lf || typeof lf === "string") return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(lf)) {
    if (typeof v === "string") { if (/^\d+$/.test(k) && v) out.push(v); }
    else if (typeof v["path"] === "string" && v["path"]) out.push(v["path"]);
  }
  return out;
}

/** Manifest Epic (.item, JSON): InstallLocation hoặc undefined. */
export function parseEpicManifest(json: string): string | undefined {
  try {
    const j = JSON.parse(json) as { InstallLocation?: unknown };
    return typeof j.InstallLocation === "string" && j.InstallLocation.trim() ? j.InstallLocation : undefined;
  } catch { return undefined; }
}

// ---------------------------------------------------------------- Phân tích đầu ra reg.exe

export interface RegBlock { key: string; values: Record<string, { type: string; data: string }> }

/** Đầu ra `reg query KEY [/s]` → các khối khóa. Tên giá trị so khớp không phân biệt hoa thường (lưu chữ thường). */
export function parseRegDump(out: string): RegBlock[] {
  const blocks: RegBlock[] = [];
  let cur: RegBlock | undefined;
  for (const raw of out.split(/\r?\n/)) {
    if (/^HKEY_/i.test(raw)) { cur = { key: raw.trim(), values: {} }; blocks.push(cur); continue; }
    if (!cur) continue;
    const m = /^\s{2,}(.+?)\s{4}(REG_[A-Z_]+)\s{4}(.*)$/.exec(raw) ?? /^\s{2,}(.+?)\s{4}(REG_[A-Z_]+)\s*$/.exec(raw);
    if (m) cur.values[m[1]!.toLowerCase()] = { type: m[2]!, data: (m[3] ?? "").trim() };
  }
  return blocks;
}

// ---------------------------------------------------------------- Lớp truy cập (tiêm được)

export interface LibraryFs {
  readText(path: string): Promise<string | undefined>;
  /** Tên các mục trong thư mục; undefined nếu không đọc được. */
  listDir(path: string): Promise<string[] | undefined>;
  isDir(path: string): Promise<boolean>;
}
export interface RegistryQuery {
  /** Đầu ra thô của `reg query KEY [/s]`; chuỗi rỗng nếu khóa không có/lỗi. */
  dump(key: string, recurse?: boolean): Promise<string>;
}

export const realFs: LibraryFs = {
  async readText(p) { try { return await fsp.readFile(p, "utf8"); } catch { return undefined; } },
  async listDir(p) { try { return await fsp.readdir(p); } catch { return undefined; } },
  async isDir(p) { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } },
};
export const realRegistry: RegistryQuery = {
  dump: (key, recurse) => new Promise<string>((res) => {
    execFile("reg.exe", ["query", key, ...(recurse ? ["/s"] : [])], { timeout: 5000, windowsHide: true, maxBuffer: 4 << 20 }, (_e, out) => res(out ?? ""));
  }),
};

export interface GameLibraryDeps {
  fs?: LibraryFs;
  reg?: RegistryQuery;
  /** Biến môi trường (ProgramData). */
  env?: Record<string, string | undefined>;
  /** Ổ đĩa cần xét cho XboxGames, vd ["c:", "d:"]. Mặc định C..Z. */
  drives?: string[];
  now?: () => number;
  /** Thời gian sống của cache (mặc định 10 phút). */
  ttlMs?: number;
  /** Quá thời gian này cho một lần kiểm đường dẫn (ổ mạng treo) thì coi như không có. */
  probeTimeoutMs?: number;
  log?: (msg: string) => void;
}

export interface GameLibrary {
  /** Trả cache nếu còn hạn, không thì quét. Các lệnh gọi đồng thời dùng chung một lần quét. */
  get(): Promise<string[]>;
  /** Quét lại ngay (bỏ qua cache). */
  refresh(): Promise<string[]>;
  /** Kết quả quét gần nhất (đồng bộ; rỗng nếu chưa quét). */
  cached(): string[];
}

const defaultDrives = (): string[] => Array.from({ length: 24 }, (_, i) => `${String.fromCharCode(99 + i)}:`);

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((res) => {
    const t = setTimeout(() => res(fallback), ms);
    t.unref?.();
    p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); });
  });
}

export async function scanGameLibraries(d: GameLibraryDeps = {}): Promise<string[]> {
  const fs = d.fs ?? realFs;
  const reg = d.reg ?? realRegistry;
  const env = d.env ?? process.env;
  const tmo = d.probeTimeoutMs ?? 3000;
  const dirOk = (p: string) => withTimeout(fs.isDir(p), tmo, false);
  const out = new Set<string>();
  const add = async (p: string | undefined, checkDir = true) => {
    if (!p) return;
    const n = normalizePath(p);
    if (n.length <= 3 || /^[a-z]:\/?$/.test(n)) return; // không nhận gốc ổ đĩa: sẽ khớp mọi thứ
    if (checkDir && !(await dirOk(p))) return;
    out.add(n);
  };
  const guard = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { d.log?.(`quét ${name} lỗi: ${(e as Error).message}`); } };

  // Steam: SteamPath + libraryfolders.vdf → <thư viện>\steamapps\common
  await guard("steam", async () => {
    let steamPath = parseRegDump(await reg.dump("HKCU\\Software\\Valve\\Steam"))[0]?.values["steampath"]?.data;
    if (!steamPath) steamPath = parseRegDump(await reg.dump("HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam"))[0]?.values["installpath"]?.data;
    if (!steamPath) return;
    const libs = new Set<string>([steamPath]);
    for (const rel of ["steamapps/libraryfolders.vdf", "config/libraryfolders.vdf"]) {
      const txt = await fs.readText(join(steamPath, rel));
      if (txt) { for (const l of parseSteamLibraryFolders(txt)) libs.add(l); break; }
    }
    for (const l of libs) await add(join(l, "steamapps", "common"));
  });

  // Epic: ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item → InstallLocation
  await guard("epic", async () => {
    const dir = join(env["ProgramData"] ?? "C:\\ProgramData", "Epic", "EpicGamesLauncher", "Data", "Manifests");
    const names = (await fs.listDir(dir)) ?? [];
    for (const n of names.filter((x) => x.toLowerCase().endsWith(".item")).slice(0, 500)) {
      const txt = await fs.readText(join(dir, n));
      if (txt) await add(parseEpicManifest(txt));
    }
  });

  // Xbox: <ổ>\XboxGames + (nếu có) registry GamingServices (cấu trúc chưa kiểm chứng: lấy mọi dữ liệu dạng đường dẫn ổ đĩa)
  await guard("xbox", async () => {
    for (const drive of d.drives ?? defaultDrives()) await add(`${drive}\\XboxGames`);
    const blocks = parseRegDump(await reg.dump("HKLM\\SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Root", true));
    for (const b of blocks) for (const v of Object.values(b.values)) if (v.type === "REG_SZ" && /^[a-z]:\\/i.test(v.data)) await add(v.data);
  });

  // GOG: HKLM\SOFTWARE\WOW6432Node\GOG.com\Games\<id> có giá trị "path"
  await guard("gog", async () => {
    for (const b of parseRegDump(await reg.dump("HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games", true))) await add(b.values["path"]?.data);
  });

  return [...out].sort();
}

export function createGameLibrary(d: GameLibraryDeps = {}): GameLibrary {
  const now = d.now ?? Date.now;
  const ttl = d.ttlMs ?? 10 * 60_000;
  let libs: string[] = [];
  let at = -Infinity;
  let inflight: Promise<string[]> | undefined;
  const refresh = (): Promise<string[]> => {
    if (inflight) return inflight;
    inflight = scanGameLibraries(d).then(
      (r) => { libs = r; at = now(); inflight = undefined; return libs; },
      () => { at = now(); inflight = undefined; return libs; }, // lỗi: giữ kết quả cũ, đừng quét dồn dập
    );
    return inflight;
  };
  return {
    get: () => (now() - at < ttl ? Promise.resolve(libs) : refresh()),
    refresh,
    cached: () => libs,
  };
}
