import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

/**
 * Máy có Node.js để chạy hook không? PATH của app có thể đã CŨ (Node cài sau khi app khởi động), nên khi `node` không chạy được thì đọc thêm
 * PATH của máy và của người dùng trong registry (thứ mà terminal/trình soạn thảo mở sau này sẽ nhận). Không tìm ở thư mục cài "quen thuộc" nằm
 * ngoài PATH: hook gọi `node` trần nên ở ngoài PATH cũng không chạy được. Đoán "không có" là an toàn: hook.ps1 chạy được trên mọi máy Windows.
 */
export interface NodeProbe {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  /** `<cmd> --version` chạy được và in ra phiên bản. */
  runs(cmd: string): boolean;
  exists(file: string): boolean;
  /** Đầu ra của `reg query <key>`. */
  regQuery(key: string): string;
}

const REG_KEYS = ["HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "HKCU\\Environment"];

const defaultProbe = (): NodeProbe => ({
  platform: process.platform,
  env: process.env,
  runs: (cmd) => {
    try {
      const r = spawnSync(cmd, ["--version"], { timeout: 5000, windowsHide: true, encoding: "utf8" });
      return r.status === 0 && /^v\d+/.test((r.stdout ?? "").trim());
    } catch { return false; }
  },
  exists: existsSync,
  regQuery: (key) => String(spawnSync("reg.exe", ["query", key], { timeout: 4000, windowsHide: true, encoding: "utf8" }).stdout ?? ""),
});

/** Đường dẫn node.exe theo PATH trong registry (mở rộng %BIẾN%); null nếu không có. */
function fromRegistry(p: NodeProbe): string | null {
  const vars = new Map<string, string>();
  for (const [k, v] of Object.entries(p.env)) if (v !== undefined) vars.set(k.toLowerCase(), v);
  const paths: string[] = [];
  for (const key of REG_KEYS) {
    let out = "";
    try { out = p.regQuery(key); } catch { continue; }
    for (const m of out.matchAll(/^ {4}(.+?) {4}REG(?:_EXPAND)?_SZ {4}(.*?)\r?$/gm)) {
      if (m[1]!.toLowerCase() === "path") paths.push(m[2]!);
      else vars.set(m[1]!.toLowerCase(), m[2]!);
    }
  }
  const expand = (s: string) => s.replace(/%([^%;]+)%/g, (all, n: string) => vars.get(n.toLowerCase()) ?? all);
  for (const dir of paths.join(";").split(";")) {
    const d = expand(expand(dir.trim().replace(/^"|"$/g, ""))).replace(/[\\/]+$/, "");
    if (!d) continue;
    const exe = `${d}\\node.exe`;
    if (p.exists(exe) && p.runs(exe)) return exe;
  }
  return null;
}

/** Lệnh chạy Node mà chính app dùng được: "node" (PATH của app) hoặc đường dẫn đầy đủ tìm qua registry; null = không có Node.js. */
export function findNode(p: NodeProbe = defaultProbe()): string | null {
  if (p.runs("node")) return "node";
  return p.platform === "win32" ? fromRegistry(p) : null;
}

export const nodeAvailable = (): boolean => findNode() !== null;

let cache: { at: number; ok: boolean } | null = null;
/** Cho các chỗ chỉ ĐỌC trạng thái (bị gọi nhiều lần): nhớ kết quả 30 s. */
export function nodeAvailableCached(ttlMs = 30_000, now = Date.now()): boolean {
  if (!cache || now - cache.at > ttlMs) cache = { at: now, ok: nodeAvailable() };
  return cache.ok;
}
