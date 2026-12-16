/**
 * Nhận diện lệnh shell phá hủy hoặc ghi đè không hoàn tác được. Đây là lớp CẢNH BÁO (buộc giữ nút để cho phép),
 * không phải ranh giới bảo mật: luôn thiên về báo thừa hơn bỏ sót.
 *
 * Tách lệnh ghép (; && || |, xuống dòng) thành từng đoạn rồi xét riêng, nên `echo ok && rm -rf x` vẫn bị bắt,
 * còn `echo "rm -rf"` thì không bị báo nhầm.
 */

const SEGMENT = /&&|\|\||[;|\n\r&]/;

/** Bỏ nội dung trong dấu nháy khỏi một đoạn lệnh (tránh báo nhầm với chuỗi chỉ để in ra). */
function stripQuoted(s: string): string {
  return s.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
}

function words(segment: string): string[] {
  return segment.trim().split(/\s+/).filter(Boolean).map((w) => w.toLowerCase());
}

/** Bỏ tiền tố vô hại: sudo/env/time/nohup/command/VAR=val… để lấy lệnh thật. */
function head(ws: string[]): { cmd: string; args: string[]; sudo: boolean } {
  let i = 0;
  let sudo = false;
  while (i < ws.length) {
    const w = ws[i]!;
    if (w === "sudo" || w === "doas") { sudo = true; i++; continue; }
    if (["env", "time", "nohup", "command", "exec", "nice", "xargs"].includes(w) || /^[a-z_][a-z0-9_]*=/.test(w)) { i++; continue; }
    break;
  }
  const cmd = (ws[i] ?? "").replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat)$/, "");
  return { cmd, args: ws.slice(i + 1), sudo };
}

const hasShortFlag = (args: string[], ch: string) => args.some((a) => /^-[a-z]+$/.test(a) && a.includes(ch));

function dangerousSegment(raw: string): boolean {
  const seg = stripQuoted(raw);
  const { cmd, args, sudo } = head(words(seg));
  if (!cmd) return false;
  if (sudo) return true;

  // Xóa đệ quy
  if (cmd === "rm" && (hasShortFlag(args, "r") || args.includes("--recursive"))) return true;
  if (["rd", "rmdir", "del", "erase"].includes(cmd) && args.includes("/s")) return true;
  if (["remove-item", "ri"].includes(cmd) && args.some((a) => a === "-recurse" || /^-r(e|ec|ecu|ecur|ecurs)?$/.test(a))) return true;
  if (cmd === "find" && (args.includes("-delete") || (args.includes("-exec") && args.includes("rm")))) return true;
  if (cmd === "shred" || cmd === "wipe") return true;

  // Git: ghi đè lịch sử / mất thay đổi chưa commit
  if (cmd === "git") {
    const sub = args.find((a) => !a.startsWith("-")) ?? "";
    const rest = args.slice(args.indexOf(sub) + 1);
    if (sub === "push" && (args.some((a) => a === "--force" || a.startsWith("--force-") || a === "-f" || a === "--delete" || a === "--mirror" || a === "-d") || rest.some((a) => a.startsWith("+") || a.startsWith(":")) || hasShortFlag(rest, "f"))) return true;
    if (sub === "reset" && rest.includes("--hard")) return true;
    if (sub === "clean" && (hasShortFlag(rest, "f") || rest.includes("--force"))) return true;
    if (sub === "branch" && (raw.includes(" -D") || rest.includes("--force") && rest.includes("-d"))) return true;
    if (sub === "checkout" && (rest.includes(".") || rest.includes("--") && rest.includes("."))) return true;
    if (sub === "restore" && rest.includes(".") && !rest.includes("--staged")) return true;
    if (sub === "stash" && (rest[0] === "drop" || rest[0] === "clear")) return true;
    if (sub === "filter-branch" || sub === "filter-repo") return true;
    if (sub === "reflog" && rest.includes("expire")) return true;
    if (sub === "gc" && rest.some((a) => a.startsWith("--prune"))) return true;
  }

  // Hệ thống / đĩa
  if (["mkfs", "diskpart", "shutdown", "reboot", "halt", "poweroff", "stop-computer", "restart-computer", "fdisk", "parted", "format-volume", "clear-disk", "remove-partition", "cipher"].includes(cmd) || cmd.startsWith("mkfs.")) return true;
  if (cmd === "format" && args.some((a) => /^[a-z]:$/.test(a))) return true;
  if (cmd === "dd" && args.some((a) => a.startsWith("of=/dev/") || a.startsWith("if="))) return true;
  if ((cmd === "chmod" || cmd === "chown") && (hasShortFlag(args, "r") || args.includes("--recursive")) && (args.includes("777") || args.some((a) => a === "/" || a.startsWith("/etc")))) return true;
  if (["reg", "regedit"].includes(cmd) && args.includes("delete")) return true;
  if (cmd === "taskkill" && args.includes("/f") && args.some((a) => a === "/im" || a === "/pid")) return true;
  if (cmd === "kill" && args.includes("-9") && args.includes("-1")) return true;

  // Cơ sở dữ liệu / hạ tầng
  if (["psql", "mysql", "sqlite3", "mongo", "mongosh", "redis-cli", "sqlcmd"].includes(cmd) && /drop\s+(table|database|schema)|truncate\s+table|delete\s+from\s+\w+\s*;?\s*$|flushall|flushdb/i.test(seg)) return true;
  if (["terraform", "tofu"].includes(cmd) && (args.includes("destroy") || args.includes("-auto-approve"))) return true;
  if (cmd === "kubectl" && (args.includes("delete") && (args.includes("--all") || args.includes("namespace") || args.includes("ns")))) return true;
  if (cmd === "docker" && ((args[0] === "system" || args[0] === "volume") && args[1] === "prune")) return true;
  if (cmd === "docker" && args[0] === "rm" && hasShortFlag(args, "f")) return true;

  // Gói / publish
  if (["npm", "pnpm", "yarn", "cargo", "gem", "twine"].includes(cmd) && (args.includes("publish") || args.includes("unpublish") || args.includes("yank"))) return true;

  // Chuyển hướng ghi đè vào thiết bị / file hệ thống
  if (/>\s*\/dev\/(sd|nvme|hd)[a-z0-9]*/i.test(seg) || />\s*\/etc\//i.test(seg)) return true;

  return false;
}

/** Cả chuỗi (không bỏ nháy) cho các mẫu chỉ có nghĩa khi nhìn toàn bộ lệnh: tải về rồi chạy ngay. */
function wholeCommandDangerous(command: string): boolean {
  const c = command.toLowerCase();
  const fetch = /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/.test(c);
  if (fetch && /\|\s*(sudo\s+)?(sh|bash|zsh|dash|python3?|node|perl|ruby|iex|invoke-expression|powershell|pwsh)\b/.test(c)) return true;
  if (/\b(iex|invoke-expression)\b/.test(c) && fetch) return true;
  if (/\b(bash|sh)\s+<\(\s*(curl|wget)/.test(c)) return true;
  if (/\bdrop\s+(table|database|schema)\b|\btruncate\s+table\b/.test(c)) return true;
  if (/\bformat\s+[a-z]:/.test(c)) return true;
  if (/\b(powershell|pwsh)\b.*-(enc|encodedcommand)\b/.test(c)) return true; // lệnh mã hóa: không xem được nội dung
  if (/\bbase64\b.*\|\s*(sh|bash)\b/.test(c)) return true;
  return false;
}

export function isDangerous(command: string): boolean {
  if (!command) return false;
  if (wholeCommandDangerous(command)) return true;
  return command.split(SEGMENT).some((seg) => dangerousSegment(seg));
}
