# Nhìn đúng thứ người dùng thấy: đọc màn hình đã ghép (DXGI Desktop Duplication) và bộ đếm GPU, CPU của Windows. Chỉ đọc; không lưu hình, chỉ trả vị trí dấu đo.
# Lệnh qua stdin: "gpu" → bộ đếm cộng dồn theo pid; "scan <ms> <x> <y> <w> <h>" → mỗi khung mới một dòng [giờ QPC (ms), số khung gộp, x trái dấu, y trên dấu, mã khung].
$ErrorActionPreference = 'Stop'
$src = @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Globalization; using System.Runtime.InteropServices; using System.Text;
public static unsafe class Eye {
  [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid iid, out IntPtr p);
  [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(IntPtr ad, int type, IntPtr sw, uint flags, IntPtr lv, uint nlv, uint sdk, out IntPtr dev, IntPtr got, out IntPtr ctx);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  delegate int Enum(IntPtr t, uint i, out IntPtr o); delegate int Dup(IntPtr t, IntPtr dev, out IntPtr o); delegate int Acq(IntPtr t, uint ms, byte* info, out IntPtr res); delegate int Rel(IntPtr t);
  delegate int Tex(IntPtr t, int* desc, IntPtr init, out IntPtr o); delegate void Copy(IntPtr t, IntPtr dst, uint ds, uint x, uint y, uint z, IntPtr src, uint ss, int* box); delegate int Map(IntPtr t, IntPtr r, uint s, uint type, uint f, IntPtr* m); delegate void Unmap(IntPtr t, IntPtr r, uint s);
  static T F<T>(IntPtr o, int slot) { return (T)(object)Marshal.GetDelegateForFunctionPointer(((IntPtr*)*(IntPtr*)o)[slot], typeof(T)); }
  static void Ok(int hr, string w) { if (hr < 0) throw new Exception(w + " 0x" + hr.ToString("x8")); }
  static IntPtr As(IntPtr o, string iid) { Guid g = new Guid(iid); IntPtr r; Ok(Marshal.QueryInterface(o, ref g, out r), "QI"); return r; }
  static IntPtr dev, ctx, dup;
  public static void Aware() { SetProcessDpiAwarenessContext((IntPtr)(-4)); }
  static void Open() {
    if (dup != IntPtr.Zero) return;
    Guid fg = new Guid("770aae78-f26f-4dba-a829-253c83d1b387"); IntPtr fac, ad, op; Ok(CreateDXGIFactory1(ref fg, out fac), "factory");
    for (uint a = 0; F<Enum>(fac, 12)(fac, a, out ad) >= 0; a++) for (uint k = 0; F<Enum>(ad, 7)(ad, k, out op) >= 0; k++) {
      if (dev == IntPtr.Zero) Ok(D3D11CreateDevice(ad, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, 7, out dev, IntPtr.Zero, out ctx), "device");
      IntPtr o1 = As(op, "00cddea8-939b-4b83-a340-a685226666cc"); Ok(F<Dup>(o1, 22)(o1, dev, out dup), "duplicate"); return;
    }
    throw new Exception("không có màn hình");
  }
  public static string Scan(int ms, int x, int y, int w, int h) {
    Open(); IntPtr st; int* d = stackalloc int[11]; d[0] = w; d[1] = h; d[2] = 1; d[3] = 1; d[4] = 87; d[5] = 1; d[6] = 0; d[7] = 3; d[8] = 0; d[9] = 0x20000; d[10] = 0;
    Ok(F<Tex>(dev, 5)(dev, d, IntPtr.Zero, out st), "texture");
    Acq acq = F<Acq>(dup, 8); Rel rel = F<Rel>(dup, 14); Copy copy = F<Copy>(ctx, 46); Map map = F<Map>(ctx, 14); Unmap un = F<Unmap>(ctx, 15);
    byte* info = stackalloc byte[48]; IntPtr* m = stackalloc IntPtr[2]; int* box = stackalloc int[6]; box[0] = x; box[1] = y; box[2] = 0; box[3] = x + w; box[4] = y + h; box[5] = 1;
    double f = Stopwatch.Frequency / 1000.0; long end = Stopwatch.GetTimestamp() + (long)(ms * f); StringBuilder s = new StringBuilder("["); bool first = true;
    while (Stopwatch.GetTimestamp() < end) {
      IntPtr res; int hr = acq(dup, 50, info, out res); if (hr == unchecked((int)0x887A0027)) continue;
      if (hr < 0) { Marshal.Release(dup); dup = IntPtr.Zero; Open(); acq = F<Acq>(dup, 8); rel = F<Rel>(dup, 14); continue; }
      long at = *(long*)info; int acc = *(int*)(info + 16);
      if (at != 0) {
        IntPtr t = As(res, "6f15aaf2-d208-4e89-9ab4-489535d34f9c"); copy(ctx, st, 0, 0, 0, 0, t, 0, box); Marshal.Release(t); Ok(map(ctx, st, 0, 1, 0, m), "map");
        int stride = (int)((long)m[1] & 0xffffffff) / 4, fx = -1, fy = -1, id = -1; uint* px = (uint*)m[0];
        for (int j = 2; j < h && fx < 0; j += 4) { uint* r = px + j * stride; for (int i = 0; i < w; i += 3) if ((r[i] & 0xffffff) == 0xff00ff) { fx = i; fy = j; break; } }
        if (fx >= 0) { while (fx > 0 && (px[fy * stride + fx - 1] & 0xffffff) == 0xff00ff) fx--; while (fy > 0 && (px[(fy - 1) * stride + fx] & 0xffffff) == 0xff00ff) fy--;
          int e = fx; while (e < w && (px[fy * stride + e] & 0xffffff) == 0xff00ff) e++; int c = (fx + e) / 2, b = fy; while (b < h && (px[b * stride + fx] & 0xffffff) == 0xff00ff) b++; id = (int)(px[((fy + b) / 2) * stride + c] & 0xffff); }
        un(ctx, st, 0); s.Append(first ? "[" : ",[").Append((at / f).ToString("0.000", CultureInfo.InvariantCulture)).Append(',').Append(acc).Append(',').Append(fx < 0 ? -1 : fx + x).Append(',').Append(fy < 0 ? -1 : fy + y).Append(',').Append(id).Append(']'); first = false;
      }
      Marshal.Release(res); rel(dup);
    }
    Marshal.Release(st); return s.Append("]").ToString();
  }
}
'@
$cp = New-Object System.CodeDom.Compiler.CompilerParameters; $cp.CompilerOptions = '/unsafe /optimize'; $cp.GenerateInMemory = $true; [void]$cp.ReferencedAssemblies.Add('System.dll')
Add-Type -TypeDefinition $src -CompilerParameters $cp
[Eye]::Aware()
$eng = New-Object System.Diagnostics.PerformanceCounterCategory 'GPU Engine'; $mem = New-Object System.Diagnostics.PerformanceCounterCategory 'GPU Process Memory'
$dwm = (Get-Process dwm | Select-Object -First 1).Id; $dc = New-Object System.Diagnostics.PerformanceCounter('Process', '% Processor Time', 'dwm')
function Read-Gpu {
  $o = @{ t = [Diagnostics.Stopwatch]::GetTimestamp() * 1000.0 / [Diagnostics.Stopwatch]::Frequency; dwm = $dwm; dwmCpu = $dc.RawValue; gpu = @{}; mem = @{} }
  $r = $eng.ReadCategory()['utilization percentage']; foreach ($k in $r.Keys) { if ($k -match '^pid_(\d+)_') { $p = $Matches[1]; $o.gpu[$p] = [double]$o.gpu[$p] + $r[$k].RawValue } }
  $c = $mem.ReadCategory()['total committed']; foreach ($k in $c.Keys) { if ($k -match '^pid_(\d+)_') { $p = $Matches[1]; $o.mem[$p] = [double]$o.mem[$p] + $c[$k].RawValue } }
  $o | ConvertTo-Json -Compress -Depth 4
}
[void](Read-Gpu); [Console]::Out.WriteLine('sẵn sàng'.Length); [Console]::Out.Flush()
while ($null -ne ($l = [Console]::In.ReadLine())) {
  try { $a = $l.Trim().Split(' '); $r = if ($a[0] -eq 'gpu') { Read-Gpu } else { [Eye]::Scan([int]$a[1], [int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5]) } } catch { $r = (@{ error = "$($_.Exception.Message)" } | ConvertTo-Json -Compress) }
  [Console]::Out.WriteLine($r); [Console]::Out.Flush()
}
