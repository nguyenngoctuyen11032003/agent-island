import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { app, nativeImage } from "electron";
import { appIcons as aumidIcons, ICON_CS, pngUrl } from "./aumid-icons";
import { codexLogoFile } from "./codex-logo";
import { runPs, writeScript } from "./modules/ps";

/**
 * Icon thật của ứng dụng nơi agent đang chạy (VS Code, app Claude, terminal), lấy từ file .exe như Task Manager.
 * Ưu tiên tiến trình đang chạy (đúng bản người dùng đang dùng), sau đó các vị trí cài đặt thường gặp.
 * Ảnh 64px qua shell (vẽ 32px CSS vẫn nét ở 150–200%); shell không trả được thì lùi về app.getFileIcon (32px).
 */
export type IconSource = "vscode" | "desktop" | "cli" | "codex";
/** Nguồn là một file .exe; "codex" là thương hiệu của agent, lấy riêng (codexIcon). */
type ExeSource = Exclude<IconSource, "codex">;
const SOURCES: ExeSource[] = ["vscode", "desktop", "cli"];

/** App cài kiểu Microsoft Store: không có đường .exe cố định, tra theo AUMID khi app đang đóng. */
const CODEX_AUMID = "OpenAI.Codex_2p2nqsd0c76g0!App";
const CLAUDE_AUMIDS = ["AnthropicPBC.Claude_fnn82j28hfe8t!Claude", "Claude_pzs8sxrjxfjjc!Claude"];

const env = (k: string) => process.env[k] ?? "";
const CANDIDATES: Record<ExeSource, string[]> = {
  vscode: [join(env("LOCALAPPDATA"), "Programs", "Microsoft VS Code", "Code.exe"), join(env("ProgramFiles"), "Microsoft VS Code", "Code.exe")],
  desktop: [join(env("LOCALAPPDATA"), "AnthropicClaude", "claude.exe"), join(env("LOCALAPPDATA"), "Programs", "Claude", "Claude.exe")],
  cli: [join(env("WINDIR"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), join(env("WINDIR"), "System32", "cmd.exe")],
};

/**
 * Một lần chạy làm cả hai việc (tìm tiến trình đang chạy + lấy ảnh). Tham số: "nguồn=đường dẫn exe" (các vị trí cài đặt);
 * in mỗi nguồn một dòng JSON {src,path,png}. Code, claude (app, không phải CLI), WindowsTerminal.
 */
export const AGENT_ICON_SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
${ICON_CS}
'@
$try=@{vscode=@();desktop=@();cli=@()}
Get-Process Code,claude,WindowsTerminal -ErrorAction SilentlyContinue | ? Path | % {
  if($_.Name -eq 'Code'){ $try.vscode+=$_.Path }
  elseif($_.Name -eq 'WindowsTerminal'){ $try.cli+=$_.Path }
  # claude.exe của CLI (.local\bin, npm, tiện ích VS Code, bản claude-code đi kèm app) không phải app desktop.
  elseif($_.Path -notmatch '\\\.local\\bin\\|\\npm\\|node_modules|\\extensions\\|claude-code'){ $try.desktop+=$_.Path }
}
foreach($a in $args){ $k,$p=([string]$a).Split('=',2); if($try.ContainsKey($k)){ $try[$k]+=$p } }
foreach($k in 'vscode','desktop','cli'){
  $hit=$null
  foreach($p in ($try[$k] | Select-Object -Unique)){
    if(-not (Test-Path -LiteralPath $p)){ continue }
    if($hit -eq $null){ $hit=@{src=$k;path=$p;png=''} }
    $r=$null; try { $r=[AiAumidIcon]::Read($p, 64) } catch {}
    if($r -and $r[1]){ $hit=@{src=$k;path=$p;png=$r[1]}; break }
  }
  if($hit){ [Console]::Out.WriteLine(($hit|ConvertTo-Json -Compress)) }
}
`;

/** Ảnh 64px và đường dẫn tìm được của từng nguồn; lỗi PowerShell → rỗng (còn đường lùi getFileIcon). */
async function shellIcons(): Promise<Partial<Record<ExeSource, { path: string; url?: string }>>> {
  const found: Partial<Record<ExeSource, { path: string; url?: string }>> = {};
  if (process.platform !== "win32") return found;
  try {
    const args = SOURCES.flatMap((s) => CANDIDATES[s].filter((p) => isAbsolute(p) && existsSync(p)).map((p) => `${s}=${p}`));
    for (const line of (await runPs(writeScript("app-icons.ps1", AGENT_ICON_SCRIPT), args, 15_000)).split("\n")) {
      try {
        const r = JSON.parse(line) as { src?: ExeSource; path?: unknown; png?: unknown };
        if (!r.src || !SOURCES.includes(r.src) || typeof r.path !== "string") continue;
        const url = pngUrl(r.png);
        found[r.src] = { path: r.path, ...(url ? { url } : {}) };
      } catch { /* dòng rác */ }
    }
  } catch { /* PowerShell lỗi/bị chặn */ }
  return found;
}

async function aumidUrl(aumids: readonly string[]): Promise<string | undefined> {
  for (const id of aumids) {
    const key = aumidIcons.register(id);
    const url = key ? (await aumidIcons.get(key).catch(() => undefined))?.url : undefined;
    if (url) return url;
  }
  return undefined;
}

/** Logo Codex như trong VS Code; không có tiện ích thì icon app ChatGPT/Codex trên máy. */
async function codexIcon(): Promise<string | undefined> {
  const file = codexLogoFile([".vscode", ".vscode-insiders", ".cursor"].map((d) => join(homedir(), d, "extensions")));
  if (file) {
    const img = nativeImage.createFromPath(file);
    if (!img.isEmpty()) return img.resize({ width: 64, height: 64, quality: "best" }).toDataURL();
  }
  return aumidUrl([CODEX_AUMID]);
}

let cache: Partial<Record<IconSource, string>> = {};
let at = 0;
let pending: Promise<Partial<Record<IconSource, string>>> | null = null;

export function appIcons(): Promise<Partial<Record<IconSource, string>>> {
  // Đủ cả thì giữ lâu; thiếu thì thử lại sau 1 phút (có thể người dùng vừa mở VS Code / app Claude).
  const ttl = Object.keys(cache).length === SOURCES.length + 1 ? 30 * 60_000 : 60_000;
  if (Date.now() - at < ttl) return Promise.resolve(cache);
  pending ??= (async () => {
    const live = SOURCES.every((s) => cache[s]) ? {} : await shellIcons();
    const out: Partial<Record<IconSource, string>> = { ...cache };
    for (const src of SOURCES) {
      if (out[src]) continue;
      const url = live[src]?.url;
      if (url) { out[src] = url; continue; }
      const paths = [live[src]?.path, ...CANDIDATES[src]].filter((p): p is string => !!p && existsSync(p));
      for (const p of paths) {
        try { const img = await app.getFileIcon(p, { size: "normal" }); if (!img.isEmpty()) { out[src] = img.toDataURL(); break; } } catch { /* thử đường dẫn kế */ }
      }
    }
    if (!out.desktop && process.platform === "win32") { const url = await aumidUrl(CLAUDE_AUMIDS); if (url) out.desktop = url; }
    if (!out.codex) { const url = await codexIcon().catch(() => undefined); if (url) out.codex = url; }
    cache = out; at = Date.now(); pending = null;
    return out;
  })();
  return pending;
}
