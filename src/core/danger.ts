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
  const cmd = (ws[i] ?? "").replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|com)$/, "");
  return { cmd, args: ws.slice(i + 1), sudo };
}

const hasShortFlag = (args: string[], ch: string) => args.some((a) => /^-[a-z]+$/.test(a) && a.includes(ch));

/** Cờ đệ quy kiểu PowerShell: -Recurse, -Rec, -r, -Recurse:$true (PowerShell nhận mọi tiền tố không mơ hồ). */
const psRecurse = (args: string[]) => args.some((a) => /^-r(e|ec|ecu|ecur|ecurs|ecurse)?$/.test(a.replace(/:.*$/, "")));
/** Cờ kiểu cmd, kể cả viết dính nhau: /s, /s/q, /q/s. */
const cmdSwitch = (args: string[], sw: string) => args.some((a) => a.startsWith("/") && a.slice(1).split("/").includes(sw));

/** Lệnh chạy chuỗi như một lệnh khác: nội dung trong nháy của chúng phải được xét như lệnh thật. */
const WRAPPERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "eval", "iex", "invoke-expression", "cmd", "powershell", "pwsh", "wsl", "su", "start-process", "saps"]);

/** Nội dung các chuỗi trong nháy của một đoạn (đơn và kép). */
function quotedParts(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)) out.push(m[1] ?? m[2] ?? "");
  return out;
}

function dangerousSegment(raw: string, depth: number): boolean {
  const seg = stripQuoted(raw);
  const { cmd, args, sudo } = head(words(seg));
  if (!cmd) return false;
  if (sudo) return true;
  // bash -c "…", eval "…", iex '…', cmd /c "…", powershell -Command "…", bash <<< "…"
  if (WRAPPERS.has(cmd) && quotedParts(raw).some((q) => check(q, depth + 1))) return true;
  // Phần sau cờ chạy-chuỗi nhưng KHÔNG đặt trong nháy: `cmd /c rd /s /q x`, `powershell -c Remove-Item -Recurse x`, `bash -c rm -rf x`.
  if (WRAPPERS.has(cmd)) {
    const m = /(?:^|\s)(?:\/[ck]|-(?:c|command|lc|lic|ec?))\s+([\s\S]+)$/i.exec(raw);
    if (m && check(m[1]!, depth + 1)) return true;
  }

  // Xóa đệ quy
  if (cmd === "rm" && (hasShortFlag(args, "r") || args.includes("--recursive"))) return true;
  if (["rd", "rmdir", "del", "erase"].includes(cmd) && (cmdSwitch(args, "s") || psRecurse(args))) return true;
  if (["remove-item", "ri"].includes(cmd) && psRecurse(args)) return true;
  if (cmd === "find" && (args.includes("-delete") || (args.includes("-exec") && args.includes("rm")))) return true;
  if (cmd === "shred" || cmd === "wipe") return true;

  // Git: ghi đè lịch sử / mất thay đổi chưa commit
  if (cmd === "git") {
    // Bỏ các tùy chọn toàn cục đứng trước lệnh con: `git -C dir push -f`, `git -c k=v push -f`, `git --git-dir=.git push -f`.
    let gi = 0;
    while (gi < args.length && args[gi]!.startsWith("-")) gi += ["-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(args[gi]!) ? 2 : 1;
    const sub = args[gi] ?? "";
    const rest = args.slice(gi + 1);
    if (sub === "push" && (args.some((a) => a === "--force" || a.startsWith("--force-") || a === "-f" || a === "--delete" || a === "--mirror" || a === "-d") || rest.some((a) => a.startsWith("+") || a.startsWith(":")) || hasShortFlag(rest, "f"))) return true;
    if (sub === "reset" && rest.includes("--hard")) return true;
    if (sub === "clean" && (hasShortFlag(rest, "f") || rest.includes("--force"))) return true;
    if (sub === "branch" && (raw.includes(" -D") || rest.includes("--force") && rest.includes("-d"))) return true;
    if (sub === "checkout" && (rest.includes(".") || rest.includes("--") && rest.includes("."))) return true;
    if (sub === "restore" && rest.includes(".") && !rest.includes("--staged")) return true;
    if ((sub === "checkout" || sub === "switch") && (rest.includes("-f") || rest.includes("--force") || rest.includes("--discard-changes"))) return true;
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
  // Windows: bảng khởi động, bản sao bóng, quyền, leo thang, giảm bảo vệ, tải-và-chạy bằng công cụ có sẵn (LOLBin).
  if (["bcdedit", "runas", "mshta", "add-mppreference"].includes(cmd)) return true;
  if (cmd === "vssadmin" && args.includes("delete")) return true;
  if (cmd === "wmic" && args.includes("delete")) return true;
  if (cmd === "takeown" && cmdSwitch(args, "r")) return true;
  if (cmd === "icacls" && args.includes("/grant") && args.some((a) => /everyone|s-1-1-0/.test(a))) return true;
  if (["start-process", "saps"].includes(cmd) && args.includes("-verb") && args.includes("runas")) return true;
  if (cmd === "set-executionpolicy" && args.some((a) => a === "unrestricted" || a === "bypass")) return true;
  if (cmd === "set-mppreference" && args.some((a) => a.startsWith("-disable") || a.startsWith("-exclusion"))) return true;
  if (cmd === "certutil" && args.some((a) => /^[-/](urlcache|decode|decodehex)$/.test(a))) return true;
  if (cmd === "bitsadmin" && args.some((a) => /^\/(transfer|create|addfile)$/.test(a))) return true;
  if (cmd === "rundll32" && /javascript:|https?:/i.test(raw)) return true;
  if (cmd === "regsvr32" && /\/i:\s*https?:|scrobj/i.test(raw)) return true;
  if (cmd === "taskkill" && args.includes("/f") && args.some((a) => a === "/im" || a === "/pid")) return true;
  if (cmd === "kill" && args.includes("-9") && args.includes("-1")) return true;

  // Cơ sở dữ liệu / hạ tầng
  if (["psql", "mysql", "sqlite3", "mongo", "mongosh", "redis-cli", "sqlcmd"].includes(cmd) && /drop\s+(table|database|schema)|truncate\s+table|delete\s+from\s+\w+\s*;?\s*$|flushall|flushdb/i.test(seg)) return true;
  if (["terraform", "tofu"].includes(cmd) && (args.includes("destroy") || args.includes("-destroy") || args.includes("-auto-approve"))) return true;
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
  const fetch = /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|downloaddata|downloadfile)\b/.test(c);
  // Đích của đường ống có thể kèm sudo và đường dẫn đầy đủ (| /bin/bash, | sudo -E sh).
  if (fetch && /\|\s*(?:sudo\s+(?:-\S+\s+)*)?(?:\S*[\\/])?(sh|bash|zsh|dash|ksh|python3?|node|perl|ruby|iex|invoke-expression|powershell|pwsh)\b/.test(c)) return true;
  // eval "$(curl …)", sh -c "$(curl …)", source <(curl …)
  if (/(?:\b(?:eval|source|sh|bash|zsh|dash|ksh)\b|(?:^|\s)\.)\s+(?:-c\s+)?["']?(?:\$\(|<\(|`)\s*(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b/.test(c)) return true;
  // .NET xóa thư mục/tệp trực tiếp: [System.IO.Directory]::Delete(path, $true)
  if (/\]::delete\s*\(/.test(c)) return true;
  if (/\b(iex|invoke-expression)\b/.test(c) && fetch) return true;
  if (/\b(bash|sh)\s+<\(\s*(curl|wget)/.test(c)) return true;
  if (/\bdrop\s+(table|database|schema)\b|\btruncate\s+table\b/.test(c)) return true;
  if (/\bformat\s+[a-z]:/.test(c)) return true;
  // Lệnh mã hóa: không xem được nội dung. PowerShell nhận mọi tiền tố không mơ hồ: -e, -ec, -enc, -EncodedCommand…
  // Hai phép thử rời nhau (không dùng `.*` giữa chúng: với đầu vào lặp "powershell powershell …" nó chạy bậc hai, 1 MB ≈ 1 phút).
  if (/\b(powershell|pwsh)(\.exe)?\b/.test(c) && /\s-(e|ec|en[a-z]*)\b/.test(c)) return true;
  if (/frombase64string/.test(c) && /\b(iex|invoke-expression)\b|\|\s*(sh|bash)\b/.test(c)) return true;
  if (/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(c)) return true; // fork bomb
  if (/\bbase64\b/.test(c) && /\|\s*(?:sudo\s+)?(?:\S*[\\/])?(sh|bash|zsh|dash|ksh|python3?|perl|ruby|node|iex|powershell|pwsh)\b/.test(c)) return true;
  return false;
}

/** Lệnh con được shell thực thi ngay cả trong nháy kép: $(…) và `…` (bỏ phần nháy đơn, nơi bash không bung). */
function substitutions(command: string): string[] {
  const s = command.replace(/'[^']*'/g, "''");
  const out: string[] = [];
  for (const m of s.matchAll(/\$\(((?:[^()]|\([^()]*\))*)\)/g)) out.push(m[1]!);
  for (const m of s.matchAll(/`([^`]+)`/g)) out.push(m[1]!);
  return out;
}

const MAX_DEPTH = 4;

function check(command: string, depth: number): boolean {
  if (!command || depth > MAX_DEPTH) return false;
  if (wholeCommandDangerous(command)) return true;
  if (substitutions(command).some((inner) => check(inner, depth + 1))) return true;
  return command.split(SEGMENT).some((seg) => dangerousSegment(seg, depth));
}

/** Lệnh dài hơn mức này không phân tích kịp một cách đáng tin: coi là nguy hiểm (buộc người dùng xem kỹ), thay vì treo tiến trình chính. */
export const MAX_ANALYZE_CHARS = 200_000;

export function isDangerous(command: string): boolean {
  if (command.length > MAX_ANALYZE_CHARS) return true;
  return check(command, 0);
}
