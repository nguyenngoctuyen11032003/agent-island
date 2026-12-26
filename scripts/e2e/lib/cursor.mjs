// Đọc hình mũi tên đang dùng của Windows (chỉ đọc) và trả bộ con trỏ gốc khi một ca hỏng. Không đụng vị trí chuột.
import { execFileSync } from "node:child_process";
const ps = (script) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

const ARROW = `Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition 'using System; using System.Drawing; using System.Runtime.InteropServices; public static class P { [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr h, int n); [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr c, int w, int h, uint s, IntPtr b, uint f); public static string H() { using (var b = new Bitmap(64, 64)) { using (var g = Graphics.FromImage(b)) { g.Clear(Color.Teal); var d = g.GetHdc(); DrawIconEx(d, 0, 0, LoadCursor(IntPtr.Zero, 32512), 0, 0, 0, IntPtr.Zero, 3); g.ReleaseHdc(d); } uint n = 17; for (int y = 0; y < 64; y++) for (int x = 0; x < 64; x++) n = unchecked(n * 31 + (uint)b.GetPixel(x, y).ToArgb()); return n.ToString("x8"); } } }'; [P]::H()`;
/** dấu vân tay của hình mũi tên, đọc từ một tiến trình khác */
export const arrowHash = () => ps(ARROW);
/** nạp lại bộ con trỏ người dùng đã chọn */
export const restoreCursors = () => ps(`Add-Type -Namespace E2e -Name Cur -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr p, uint f);'; [void][E2e.Cur]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 0)`);
