import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";

/**
 * Bảng Share của Windows cho các tệp trên Kệ (Nearby Share, Mail, Teams, OneNote…).
 * Electron không có API này (ShareMenu chỉ có trên macOS), nên một PowerShell nhỏ mở một cửa sổ 1×1 của chính nó,
 * gọi IDataTransferManagerInterop.GetForWindow/ShowShareUIForWindow và đưa tệp vào DataRequested.
 * Đường dẫn đi qua một tệp UTF-8 tạm (không nằm trong dòng lệnh: không tiêm lệnh được); mỗi lúc chỉ một bảng.
 * Tham khảo hành vi: quiera-island `platform/windows/share.rs` (GPL-3.0). Đã chạy thật trên Windows 11.
 */

export interface ShareResult { ok: boolean; message?: string }
export interface ShareAnchor { x: number; y: number }

const MAX_FILES = 50;
/** Thời gian tối đa một bảng Share được giữ (người dùng bỏ đi mà Windows không báo hủy). */
const LIFETIME_MS = 5 * 60_000;
const READY_TIMEOUT_MS = 20_000;

/** Tiêu đề bảng Share: tên tệp nếu chỉ một, ngược lại "n tệp". */
export function shareTitle(paths: readonly string[], vi: boolean): string {
  if (paths.length === 1) return basename(paths[0]!);
  return vi ? `${paths.length} tệp` : `${paths.length} files`;
}

/** Giữ đường dẫn tuyệt đối còn tồn tại, không trùng, tối đa 50 (tệp và thư mục). */
export function shareablePaths(paths: readonly string[], exists: (p: string) => boolean): string[] {
  const out: string[] = [];
  for (const p of paths) {
    if (typeof p !== "string" || !isAbsolute(p) || /[\r\n]/.test(p) || out.includes(p) || !exists(p)) continue;
    out.push(p);
    if (out.length >= MAX_FILES) break;
  }
  return out;
}

/** Một dòng trạng thái do script in ra (`AI-SHARE <tên> [chi tiết]`). */
export type ShareEvent = { kind: "shown" } | { kind: "target"; detail: string } | { kind: "done" } | { kind: "canceled" } | { kind: "error"; detail: string };
export function parseShareLine(line: string): ShareEvent | null {
  const m = /^AI-SHARE (\w+)(?: (.*))?$/.exec(line.trim());
  if (!m) return null;
  const detail = (m[2] ?? "").slice(0, 300);
  switch (m[1]) {
    case "shown": return { kind: "shown" };
    case "target": return { kind: "target", detail };
    case "done": return { kind: "done" };
    case "canceled": return { kind: "canceled" };
    case "error": return { kind: "error", detail };
    default: return null;
  }
}

// Script PowerShell 5.1 (STA). Đọc AI_SHARE_LIST: dòng 1 = tiêu đề, các dòng sau = đường dẫn.
export const SHARE_SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
function Say([string]$s) { [Console]::Out.WriteLine("AI-SHARE " + $s); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $code = @"
using System; using System.Runtime.InteropServices;
[ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAiShareInterop { IntPtr GetForWindow(IntPtr hwnd, [In] ref Guid riid); void ShowShareUIForWindow(IntPtr hwnd); }
public static class AiShare {
  [DllImport("combase.dll")] static extern int RoGetActivationFactory(IntPtr id, [In] ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object f);
  [DllImport("combase.dll")] static extern int WindowsCreateString([MarshalAs(UnmanagedType.LPWStr)] string s, int len, out IntPtr h);
  static IAiShareInterop Interop() {
    const string cls = "Windows.ApplicationModel.DataTransfer.DataTransferManager";
    IntPtr h; Marshal.ThrowExceptionForHR(WindowsCreateString(cls, cls.Length, out h));
    Guid iid = typeof(IAiShareInterop).GUID; object f;
    Marshal.ThrowExceptionForHR(RoGetActivationFactory(h, ref iid, out f));
    return (IAiShareInterop)f;
  }
  public static object Manager(IntPtr hwnd) { Guid iid = new Guid("A5CAEE9B-8708-49D1-8D36-67D25A8DA00C"); return Marshal.GetObjectForIUnknown(Interop().GetForWindow(hwnd, ref iid)); }
  public static void Show(IntPtr hwnd) { Interop().ShowShareUIForWindow(hwnd); }
}
"@
  # Biên dịch một lần rồi dùng lại DLL (Add-Type mỗi lần tốn vài giây). Tên DLL gắn với nội dung mã.
  $dll = $env:AI_SHARE_DLL
  if ($dll -and (Test-Path -LiteralPath $dll)) { Add-Type -LiteralPath $dll }
  elseif ($dll) { try { Add-Type -TypeDefinition $code -OutputAssembly $dll; Add-Type -LiteralPath $dll } catch { Add-Type -TypeDefinition $code } }
  else { Add-Type -TypeDefinition $code }
  $null = [Windows.ApplicationModel.DataTransfer.DataTransferManager, Windows.ApplicationModel.DataTransfer, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1' })[0]
  function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(15000); if (-not $task.IsCompleted) { throw "timeout" }; $task.Result }
  $lines = [System.IO.File]::ReadAllLines($env:AI_SHARE_LIST, [System.Text.Encoding]::UTF8)
  $title = $lines[0]
  $items = New-Object 'System.Collections.Generic.List[Windows.Storage.IStorageItem]'
  foreach ($p in ($lines | Select-Object -Skip 1)) {
    if (-not $p) { continue }
    try {
      if ([System.IO.Directory]::Exists($p)) { $items.Add((Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($p)) ([Windows.Storage.StorageFolder]))) }
      else { $items.Add((Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile]))) }
    } catch { Say ("error unreadable " + [System.IO.Path]::GetFileName($p)); exit 2 }
  }
  $form = New-Object System.Windows.Forms.Form
  $form.ShowInTaskbar = $false; $form.FormBorderStyle = 'None'; $form.StartPosition = 'Manual'; $form.TopMost = $true
  $form.Location = New-Object System.Drawing.Point([int]$env:AI_SHARE_X, [int]$env:AI_SHARE_Y)
  $form.Size = New-Object System.Drawing.Size(1, 1); $form.Opacity = 0.01
  $script:quitAt = [DateTime]::Now.AddMilliseconds(${LIFETIME_MS})
  $form.add_Shown({
    try {
      $mgr = [AiShare]::Manager($form.Handle)
      $mgr.add_TargetApplicationChosen({ param($s, $e) Say ("target " + $e.ApplicationName); $script:quitAt = [DateTime]::Now.AddSeconds(60) })
      $mgr.add_DataRequested({ param($s, $e)
        try {
          $data = $e.Request.Data
          $data.Properties.Title = $title
          $data.SetStorageItems($items, $true)
          try { $data.add_ShareCompleted({ param($s2, $e2) Say "done"; $form.Close() }) } catch {}
          try { $data.add_ShareCanceled({ param($s2, $e2) Say "canceled"; $form.Close() }) } catch {}
        } catch { Say ("error " + $_.Exception.Message) }
      })
      [AiShare]::Show($form.Handle)
      Say "shown"
    } catch { Say ("error " + $_.Exception.Message); $form.Close() }
  })
  $tick = New-Object System.Windows.Forms.Timer; $tick.Interval = 1000
  $tick.add_Tick({ if ([DateTime]::Now -gt $script:quitAt) { $form.Close() } })
  $tick.Start()
  [System.Windows.Forms.Application]::Run($form)
} catch { Say ("error " + $_.Exception.Message); exit 1 }
`;

/** DLL interop đã biên dịch, trong %LOCALAPPDATA%\agent-island (theo hash script: đổi mã thì biên dịch lại). */
function dllPath(): string {
  const base = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "agent-island") : join(tmpdir(), "agent-island");
  try { mkdirSync(base, { recursive: true }); } catch { return ""; }
  return join(base, `share-interop-${createHash("sha256").update(SHARE_SCRIPT).digest("hex").slice(0, 12)}.dll`);
}

let current: { child: ChildProcess; list: string } | null = null;

function cleanup() {
  if (!current) return;
  try { current.child.kill(); } catch { /* đã thoát */ }
  try { rmSync(current.list, { force: true }); } catch { /* đã xóa */ }
  current = null;
}

/** Đóng bảng Share đang mở (thoát app). */
export function stopWindowsShare(): void { cleanup(); }

/** Mở bảng Share của Windows cho các đường dẫn. Trả về khi bảng đã hiện (hoặc lỗi). */
export function shareWithWindows(paths: readonly string[], anchor: ShareAnchor, vi: boolean): Promise<ShareResult> {
  if (process.platform !== "win32") return Promise.resolve({ ok: false, message: vi ? "Chỉ có trên Windows." : "Windows only." });
  const exists = (p: string) => { try { statSync(p); return true; } catch { return false; } };
  const list = shareablePaths(paths, exists);
  if (!list.length) return Promise.resolve({ ok: false, message: vi ? "Không có tệp nào để chia sẻ." : "No file to share." });
  cleanup();
  const file = join(tmpdir(), `agent-island-share-${randomBytes(8).toString("hex")}.txt`);
  writeFileSync(file, [shareTitle(list, vi), ...list].join("\r\n"), "utf8");
  const encoded = Buffer.from(SHARE_SCRIPT, "utf16le").toString("base64");
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
    windowsHide: true,
    env: { ...process.env, AI_SHARE_LIST: file, AI_SHARE_DLL: dllPath(), AI_SHARE_X: String(Math.round(anchor.x)), AI_SHARE_Y: String(Math.round(anchor.y)) },
    stdio: ["ignore", "pipe", "ignore"],
  });
  const me = { child, list: file };
  current = me;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: ShareResult) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
    const timer = setTimeout(() => { finish({ ok: false, message: vi ? "Bảng Share không mở được (quá thời gian)." : "The Share panel did not open (timed out)." }); if (current === me) cleanup(); }, READY_TIMEOUT_MS);
    let buf = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const ev = parseShareLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (!ev) continue;
        if (ev.kind === "shown") finish({ ok: true });
        else if (ev.kind === "error") {
          const unreadable = ev.detail.startsWith("unreadable ");
          finish({ ok: false, message: unreadable ? (vi ? `Không đọc được: ${ev.detail.slice(11)} (đã bị chuyển hoặc xóa?)` : `Cannot read: ${ev.detail.slice(11)} (moved or deleted?)`) : (vi ? "Không mở được bảng Share của Windows." : "Could not open Windows' Share panel.") });
        }
      }
    });
    child.on("error", () => finish({ ok: false, message: vi ? "Không chạy được PowerShell." : "Could not start PowerShell." }));
    child.on("exit", () => {
      finish({ ok: false, message: vi ? "Bảng Share đã đóng." : "The Share panel closed." });
      try { rmSync(file, { force: true }); } catch { /* đã xóa */ }
      if (current === me) current = null;
    });
  });
}
