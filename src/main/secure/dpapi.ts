/**
 * DPAPI theo tài khoản Windows (CurrentUser) qua PowerShell/.NET, chỉ dùng ở hai lúc hiếm: tạo bản bọc dự phòng của khóa dữ liệu (một lần), và mở khóa
 * khi safeStorage không mở được. Cùng mức bảo vệ với safeStorage: khóa os_crypt trong `Local State` cũng chỉ được chính DPAPI CurrentUser bảo vệ.
 * Bí mật đi qua stdin/stdout của tiến trình con (không nằm trong dòng lệnh, không ghi tệp, không log); mã lệnh là hằng số và chỉ gọi hàm .NET tĩnh
 * (không qua cmdlet, để nhật ký module của PowerShell không ghi lại tham số). Không import electron.
 */
import { spawn } from "node:child_process";

export interface DpapiJob {
  /** protect: bọc (base64 → blob, đã mở lại thử đúng) · open: mở blob do `protect` tạo · os-key: mở khóa os_crypt trong `Local State` của Chromium. */
  op: "protect" | "open" | "os-key";
  /** base64 */
  data: string;
}
export interface Dpapi {
  /** Kết quả base64 theo thứ tự; phần tử undefined = Windows từ chối (khác tài khoản/hỏng). Trả undefined = công cụ không chạy được/quá giờ (nên thử lại sau). */
  run(jobs: readonly DpapiJob[]): Promise<Array<string | undefined> | undefined>;
}

const CODE: Record<DpapiJob["op"], string> = { protect: "1", open: "2", "os-key": "3" };
const SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$e=[Text.Encoding]::UTF8.GetBytes('agent-island:vault:v1')",
  "$u=[Security.Cryptography.DataProtectionScope]::CurrentUser",
  "foreach($l in [Console]::In.ReadToEnd().Split([char]10)){$l=$l.Trim();if($l.Length -lt 2){continue}",
  "$r='!'",
  "try{$b=[Convert]::FromBase64String($l.Substring(1));$k=$l.Substring(0,1)",
  "if($k -eq '1'){$o=[Security.Cryptography.ProtectedData]::Protect($b,$e,$u);if([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($o,$e,$u)) -ne [Convert]::ToBase64String($b)){throw 'x'}}elseif($k -eq '2'){$o=[Security.Cryptography.ProtectedData]::Unprotect($b,$e,$u)}else{$o=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,$u)}",
  "$r=[Convert]::ToBase64String($o)}catch{}",
  "[Console]::Out.WriteLine($r)}",
].join(";");

const B64 = /^[A-Za-z0-9+/]+=*$/;

export function createDpapi(o: { timeoutMs?: number; exe?: string } = {}): Dpapi {
  return {
    run: (jobs) => new Promise((resolve) => {
      if (jobs.length === 0) { resolve([]); return; }
      let out = "", done = false;
      const finish = (r: Array<string | undefined> | undefined) => { if (done) return; done = true; clearTimeout(t); resolve(r); };
      const p = spawn(o.exe ?? "powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
      const t = setTimeout(() => { finish(undefined); try { p.kill(); } catch { /* đã thoát */ } }, o.timeoutMs ?? 15_000);
      p.on("error", () => finish(undefined));
      p.stdin.on("error", () => { /* PowerShell chết sớm: "close" báo */ });
      p.stdout.setEncoding("utf8");
      p.stdout.on("data", (c: string) => { out += c; });
      p.on("close", () => {
        const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
        finish(lines.length === jobs.length ? lines.map((l) => (B64.test(l) ? l : undefined)) : undefined);
      });
      p.stdin.end(jobs.map((j) => CODE[j.op] + j.data).join("\n") + "\n");
    }),
  };
}
