import { execFile } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join } from "node:path";

/**
 * Tìm file chạy của CLI. Thứ tự: đường dẫn tùy chỉnh (Cài đặt) → PATH (`where`/`which`) → npm global → ~/.local/bin → WindowsApps.
 * Windows: spawn không shell chỉ chạy được .exe. Shim npm (`codex.cmd`/`codex`) được giải thành binary thật:
 *   codex: <npm>\node_modules\@openai\codex\…\@openai\codex-win32-<arch>\vendor\<triple>\bin\codex.exe — giống bin/codex.js của gói,
 *          kèm env CODEX_MANAGED_BY_NPM=1 + CODEX_MANAGED_PACKAGE_ROOT (codex.js đặt hai biến này trước khi chạy binary).
 *   claude: <npm>\node_modules\@anthropic-ai\claude-code\cli.js chạy bằng node.exe trên PATH (CHƯA kiểm chứng: máy thử cài bản native).
 */
export type CliName = "claude" | "codex";

export interface Resolved {
  exe: string;
  /** Tham số đứng trước tham số của CLI (vd đường dẫn cli.js khi chạy bằng node). */
  prefixArgs?: string[];
  env?: Record<string, string>;
  via: "custom" | "path" | "npm" | "local" | "windowsapps" | "managed";
}

export interface FindDeps {
  platform: NodeJS.Platform;
  arch: string;
  env: NodeJS.ProcessEnv;
  home: string;
  exists(p: string): boolean;
  realpath(p: string): string;
  /** Kết quả `where.exe <name>` / `which <name>` (mỗi dòng một đường dẫn). */
  where(name: string): Promise<string[]>;
  /** Thư mục chứa bản CLI do ứng dụng tự tải (`<root>/<claude|codex>/<phiên bản>/…`). Vắng = không có bản tự cài. */
  managedRoot?: string;
  /** Liệt kê tên thư mục con (mặc định đọc đĩa). */
  listDirs?(dir: string): string[];
}

let managedRootValue = "";
/** runtime.ts đặt một lần lúc khởi động (binary.ts giữ thuần, không import paths/Electron). */
export const setManagedRoot = (dir: string) => { managedRootValue = dir; };
export const getManagedRoot = () => managedRootValue;

export const realDeps = (): FindDeps => ({
  platform: process.platform,
  arch: process.arch,
  env: process.env,
  home: homedir(),
  managedRoot: managedRootValue || undefined,
  listDirs: (dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } },
  exists: existsSync,
  realpath: (p) => { try { return realpathSync(p); } catch { return p; } },
  where: (name) => new Promise((res) => {
    execFile(process.platform === "win32" ? "where.exe" : "which", [name], { timeout: 4000, windowsHide: true }, (_e, out) => {
      res(String(out ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    });
  }),
});

export const TRIPLE: Record<string, string> = { x64: "x86_64-pc-windows-msvc", arm64: "aarch64-pc-windows-msvc" };

const VERSION_DIR = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const verParts = (v: string) => v.split("-")[0]!.split(".").map(Number);
/** So sánh phiên bản dạng x.y.z (bản có hậu tố -alpha… xếp dưới bản chính thức cùng số). */
export function cmpVersion(a: string, b: string): number {
  const pa = verParts(a), pb = verParts(b);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return Number(!a.includes("-")) - Number(!b.includes("-"));
}

/** Đường dẫn file chạy bên trong một thư mục phiên bản do ứng dụng tải về. */
export function managedExe(dir: string, name: CliName, arch: string): string {
  return name === "claude" ? join(dir, "claude.exe") : join(dir, "vendor", TRIPLE[arch] ?? TRIPLE.x64!, "bin", "codex.exe");
}

/** Bản tự cài mới nhất còn nguyên (có file chạy). Chỉ Windows (chỉ ở đó ứng dụng tự tải CLI). */
export function findManaged(name: CliName, d: FindDeps): Resolved | null {
  if (d.platform !== "win32" || !d.managedRoot) return null;
  const base = join(d.managedRoot, name);
  const dirs = (d.listDirs ?? (() => []))(base).filter((v) => VERSION_DIR.test(v)).sort((a, b) => cmpVersion(b, a));
  for (const v of dirs) {
    const exe = managedExe(join(base, v), name, d.arch);
    if (d.exists(exe)) return { exe, via: "managed" };
  }
  return null;
}

/** Từ thư mục chứa shim npm, tìm binary thật. */
export function resolveNpmShim(shimDir: string, name: CliName, d: FindDeps): Resolved | null {
  if (name === "codex") {
    const root = join(shimDir, "node_modules", "@openai", "codex");
    if (!d.exists(root)) return null;
    const plat = `codex-win32-${d.arch}`;
    const triple = TRIPLE[d.arch] ?? TRIPLE.x64!;
    const candidates = [
      join(root, "node_modules", "@openai", plat, "vendor", triple, "bin", "codex.exe"),
      join(shimDir, "node_modules", "@openai", plat, "vendor", triple, "bin", "codex.exe"),
      join(root, "vendor", triple, "bin", "codex.exe"),
      join(root, "vendor", triple, "codex", "codex.exe"),
    ];
    const exe = candidates.find((c) => d.exists(c));
    return exe ? { exe, via: "npm", env: { CODEX_MANAGED_BY_NPM: "1", CODEX_MANAGED_PACKAGE_ROOT: d.realpath(root) } } : null;
  }
  const cli = join(shimDir, "node_modules", "@anthropic-ai", "claude-code", "cli.js");
  if (!d.exists(cli)) return null;
  const node = [join(shimDir, "node.exe"), ...(d.env.ProgramFiles ? [join(d.env.ProgramFiles, "nodejs", "node.exe")] : [])].find((p) => d.exists(p));
  return node ? { exe: node, prefixArgs: [cli], via: "npm" } : null;
}

function fromPath(p: string, name: CliName, d: FindDeps, via: Resolved["via"]): Resolved | null {
  if (!p || !d.exists(p)) return null;
  if (d.platform !== "win32") return { exe: p, via };
  const ext = extname(p).toLowerCase();
  if (ext === ".exe") return { exe: p, via };
  if ((ext === ".cmd" || ext === ".ps1" || ext === "") && basename(p, ext).toLowerCase() === name) return resolveNpmShim(dirname(p), name, d);
  return null;
}

export async function findBinary(name: CliName, customPath: string, d: FindDeps = realDeps()): Promise<Resolved | null> {
  const custom = customPath.trim();
  // Đường dẫn tùy chỉnh do người dùng đặt: nếu sai thì báo "chưa cài", không âm thầm dùng bản khác.
  if (custom) return fromPath(custom, name, d, "custom");
  for (const p of await d.where(name)) {
    const r = fromPath(p, name, d, "path");
    if (r) return r;
  }
  if (d.platform !== "win32") {
    const local = join(d.home, ".local", "bin", name);
    return d.exists(local) ? { exe: local, via: "local" } : null;
  }
  const npmDir = d.env.APPDATA ? join(d.env.APPDATA, "npm") : "";
  const viaNpm = npmDir ? resolveNpmShim(npmDir, name, d) : null;
  if (viaNpm) return viaNpm;
  const extra: Array<[string, Resolved["via"]]> = [
    [join(d.home, ".local", "bin", `${name}.exe`), "local"],
    ...(name === "claude" ? [[join(d.home, ".claude", "local", "claude.exe"), "local"] as [string, Resolved["via"]]] : []),
    ...(d.env.LOCALAPPDATA ? [[join(d.env.LOCALAPPDATA, "Microsoft", "WindowsApps", `${name}.exe`), "windowsapps"] as [string, Resolved["via"]]] : []),
  ];
  for (const [p, via] of extra) if (d.exists(p)) return { exe: p, via };
  // Cuối cùng mới tới bản ứng dụng tự tải: CLI người dùng tự cài (PATH, npm…) luôn được ưu tiên.
  return findManaged(name, d);
}
