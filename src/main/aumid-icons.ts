import { iconKeyOf, validAumid } from "../core/app-identity";
import { sha256Hex } from "../core/inbox-normalize";
import { launchAumid } from "../core/web-sender";
import { siteName, siteOfHost, siteTileUrl } from "../core/web-sites";
import { runPs, writeScript } from "./modules/ps";

/**
 * Icon THẬT và tên app theo AUMID, hỏi shell của Windows (shell:AppsFolder\<AUMID>): đúng cho app Win32, app gói và PWA.
 * Chỉ đọc trên máy, không tải gì từ mạng, không ghi đĩa (nhớ trong RAM). Không import electron để test được.
 * Trang web gửi thông báo cũng có khóa icon ở đây (`site`): icon Edge đã lưu, không thì ô hình tự vẽ.
 */
export interface AppIconInfo { url?: string; name?: string }

export const ICON_BATCH = 20;
export const ICON_MAX_BYTES = 64 * 1024;
export const ICON_NEGATIVE_TTL_MS = 10 * 60_000;
const MAX_IDS = 500;
const MAX_CACHE = 200;
const PNG_MAGIC = "iVBORw0KGg"; // 8 byte đầu của PNG ở dạng base64 (phần không phụ thuộc byte kế tiếp)

/**
 * Lớp C# lấy icon qua shell, dùng chung cho script tra một lượt (dưới đây), tiến trình đọc thông báo (modules/notifications.ts)
 * và icon nơi agent chạy (appicons.ts). `Read` nhận AUMID hoặc đường dẫn tuyệt đối tới .exe (chỉ main tự dựng: AUMID hợp lệ không có ":").
 * GetDIBits xin điểm ảnh từ trên xuống (chiều cao âm) nên ảnh đứng đúng dù DIB nguồn xếp chiều nào.
 *
 * Thông báo hệ thống ("Windows.SystemToast.*": Power & Battery, Windows Update…) KHÔNG nằm trong AppsFolder: tên và icon
 * khai ở registry `Software\Classes\AppUserModelId\<id>` (`Registered`). Loại không khai icon lấy icon của app hệ thống
 * phụ trách (Windows Security, File Explorer, còn lại là Cài đặt). Hình đơn sắc (đen/trắng) được đặt lên ô xanh để thấy
 * được trên cả nền tối lẫn sáng.
 */
export const ICON_CS = String.raw`using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
public static class AiAumidIcon {
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, w, h, stride; public short planes, bpp; public IntPtr bits; }
  [StructLayout(LayoutKind.Sequential)] struct BITMAPINFO { public int size, width, height; public short planes, bpp; public int compression, sizeImage, xppm, yppm, used, important, c0, c1, c2; }
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr bc, ref Guid bhid, ref Guid iid, out IntPtr o);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr hbm); }
  [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string path, IntPtr bc, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int c, out BITMAP b);
  [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr hbm, uint start, uint lines, byte[] bits, ref BITMAPINFO info, uint usage);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  // Có hạn giờ: COM của shell có thể treo với app hỏng, không được giữ chân người gọi. Quá hạn → null (luồng nền tự kết thúc).
  public static string[] ReadBounded(string id, int px, int ms) {
    string[] r = null;
    var t = new System.Threading.Thread(() => { try { r = Read(id, px); } catch {} });
    t.IsBackground = true;
    t.SetApartmentState(System.Threading.ApartmentState.STA);
    t.Start();
    return t.Join(ms) ? r : null;
  }
  public static string[] Read(string aumid, int px) {
    var r = Shell(aumid, px);
    if (r[1].Length == 0 && aumid.IndexOfAny(new char[] { '\\', ':', '/', '!' }) < 0) { try { Registered(aumid, px, r); } catch {} }
    return r;
  }
  static string[] Shell(string aumid, int px) {
    var iid = typeof(IShellItem).GUID; IShellItem item;
    var r = new string[] { "", "" };
    var path = aumid.Length > 2 && aumid[1] == ':' ? aumid : "shell:AppsFolder\\" + aumid;
    if (SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out item) != 0) return r;
    try { string n; item.GetDisplayName(0, out n); r[0] = n ?? ""; } catch {}
    try { r[1] = Png((IShellItemImageFactory)item, px); } catch {}
    return r;
  }
  [DllImport("shlwapi.dll", CharSet=CharSet.Unicode)] static extern int SHLoadIndirectString(string src, System.Text.StringBuilder dst, int size, IntPtr reserved);
  static string Indirect(string s) {
    var b = new System.Text.StringBuilder(1024);
    return SHLoadIndirectString(s, b, b.Capacity, IntPtr.Zero) == 0 ? b.ToString() : "";
  }
  static void Registered(string id, int px, string[] r) {
    string name = "", icon = "";
    foreach (var hive in new Microsoft.Win32.RegistryKey[] { Microsoft.Win32.Registry.CurrentUser, Microsoft.Win32.Registry.LocalMachine }) {
      using (var k = hive.OpenSubKey("Software\\Classes\\AppUserModelId\\" + id)) {
        if (k == null) continue;
        if (name.Length == 0) name = k.GetValue("DisplayName") as string ?? "";
        if (icon.Length == 0) icon = k.GetValue("IconUri") as string ?? "";
      }
    }
    if (TrayIcon(id, px, r)) return;
    if (name.StartsWith("@")) name = Indirect(name);
    if (r[0].Length == 0 && name.IndexOf(":\\") < 0) r[0] = name;
    var file = IconFile(icon);
    if (file.Length > 0) { try { var f = new FileInfo(Sharpest(file)); if (f.Length <= 1048576) r[1] = Tile(File.ReadAllBytes(f.FullName), px); } catch {} }
    if (r[1].Length > 0) return;
    var system = id.StartsWith("Windows.", StringComparison.OrdinalIgnoreCase) || id.StartsWith("Microsoft.Windows.", StringComparison.OrdinalIgnoreCase);
    if (!system) return;
    var owner = "windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel";
    if (id.IndexOf("Defender", StringComparison.OrdinalIgnoreCase) >= 0 || id.IndexOf("Security", StringComparison.OrdinalIgnoreCase) >= 0) owner = "Microsoft.SecHealthUI_8wekyb3d8bbwe!SecHealthUI";
    else if (id.EndsWith(".Explorer", StringComparison.OrdinalIgnoreCase)) owner = "Microsoft.Windows.Explorer";
    r[1] = Shell(owner, px)[1];
  }
  // Thông báo bong bóng của app khay: không có khóa AppUserModelId, Windows giữ ảnh chụp icon (PNG) ở NotifyIconSettings.
  static bool TrayIcon(string id, int px, string[] r) {
    const string prefix = "NotifyIconGeneratedAumid_";
    if (!id.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return false;
    using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey("Control Panel\\NotifyIconSettings\\" + id.Substring(prefix.Length))) {
      var png = k == null ? null : k.GetValue("IconSnapshot") as byte[];
      if (png != null && png.Length > 8) { try { r[1] = Tile(png, px); } catch {} }
    }
    return r[1].Length > 0;
  }
  // IconUri: đường dẫn tệp, "@{…pri?ms-resource://…}" hoặc "ms-resource://…" trong tài nguyên của Windows. Chỉ nhận tệp trên ổ máy.
  static string IconFile(string uri) {
    if (uri.StartsWith("ms-resource:", StringComparison.OrdinalIgnoreCase)) uri = Indirect("@{Windows?" + uri + "}");
    else if (uri.StartsWith("@{")) uri = Indirect(uri);
    uri = Environment.ExpandEnvironmentVariables(uri);
    return uri.Length > 3 && uri[1] == ':' && uri[2] == '\\' && File.Exists(uri) ? uri : "";
  }
  // Cạnh tệp khai thường có bản lớn hơn (.targetsize-64 / .scale-200); bản khai chỉ 44–66px hoặc nhỏ theo tỉ lệ màn hình.
  static string Sharpest(string file) {
    var stem = Path.GetFileNameWithoutExtension(file);
    var at = stem.LastIndexOf(".scale-", StringComparison.OrdinalIgnoreCase);
    if (at > 0) stem = stem.Substring(0, at);
    var basePath = Path.Combine(Path.GetDirectoryName(file), stem);
    foreach (var suffix in new string[] { ".targetsize-64", ".scale-200", ".scale-400" }) {
      var p = basePath + suffix + Path.GetExtension(file);
      if (File.Exists(p)) return p;
    }
    return file;
  }
  static string Tile(byte[] bytes, int px) {
    using (var input = new MemoryStream(bytes))
    using (var src = new Bitmap(input))
    using (var copy = new Bitmap(px, px, PixelFormat.Format32bppArgb))
    using (var g = Graphics.FromImage(copy))
    using (var attr = new ImageAttributes()) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
      g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
      int pad = 0;
      if (Monochrome(src)) {
        pad = px / 8;
        int d = px * 2 / 5;
        using (var shape = new System.Drawing.Drawing2D.GraphicsPath())
        using (var fill = new SolidBrush(Color.FromArgb(255, 0, 103, 192))) {
          shape.AddArc(0, 0, d, d, 180, 90); shape.AddArc(px - d, 0, d, d, 270, 90);
          shape.AddArc(px - d, px - d, d, d, 0, 90); shape.AddArc(0, px - d, d, d, 90, 90);
          shape.CloseFigure();
          g.FillPath(fill, shape);
        }
        var white = new ColorMatrix(); // giữ độ trong suốt, đổi màu thành trắng
        white.Matrix00 = 0; white.Matrix11 = 0; white.Matrix22 = 0; white.Matrix40 = 1; white.Matrix41 = 1; white.Matrix42 = 1;
        attr.SetColorMatrix(white);
      }
      attr.SetWrapMode(System.Drawing.Drawing2D.WrapMode.TileFlipXY); // không viền mờ ở mép khi phóng
      g.DrawImage(src, new Rectangle(pad, pad, px - 2 * pad, px - 2 * pad), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, attr);
      using (var ms = new MemoryStream()) { copy.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
    }
  }
  // Điểm nhìn thấy đều xám và gần như cùng một phía (tối hoặc sáng; vài điểm xám giữa ở mép vẫn tính), nền trong suốt:
  // đó là hình Windows tự tô theo theme.
  static bool Monochrome(Bitmap b) {
    int dark = 0, light = 0, seen = 0; bool clear = false;
    for (int y = 0; y < b.Height; y++) for (int x = 0; x < b.Width; x++) {
      var c = b.GetPixel(x, y);
      if (c.A < 64) { clear = true; continue; }
      if (Math.Max(c.R, Math.Max(c.G, c.B)) - Math.Min(c.R, Math.Min(c.G, c.B)) > 24) return false;
      seen++;
      if (c.R < 64) dark++; else if (c.R > 192) light++;
    }
    // Đĩa đen hình trắng (hai tông) không phải đơn sắc: tô trắng hết là mất hình bên trong.
    return clear && seen > 0 && Math.Max(dark, light) * 4 >= seen * 3 && Math.Min(dark, light) * 20 <= seen;
  }
  static string Png(IShellItemImageFactory f, int px) {
    IntPtr hbm; var s = new SIZE(); s.cx = px; s.cy = px;
    if (f.GetImage(s, 0x4, out hbm) != 0) return ""; // SIIGBF_ICONONLY
    try {
      BITMAP b; GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out b);
      if (b.bpp != 32 || b.w < 1 || b.h < 1 || b.w > 256 || b.h > 256) return "";
      var info = new BITMAPINFO(); info.size = 40; info.width = b.w; info.height = -b.h; info.planes = 1; info.bpp = 32;
      var data = new byte[b.w * b.h * 4];
      var dc = CreateCompatibleDC(IntPtr.Zero);
      try { if (GetDIBits(dc, hbm, 0, (uint)b.h, data, ref info, 0) != b.h) return ""; } finally { DeleteDC(dc); }
      bool alpha = false;
      for (int i = 3; i < data.Length; i += 4) if (data[i] != 0) { alpha = true; break; }
      if (!alpha) for (int i = 3; i < data.Length; i += 4) data[i] = 255; // icon cũ không có kênh alpha
      var pin = GCHandle.Alloc(data, GCHandleType.Pinned);
      try {
        using (var src = new Bitmap(b.w, b.h, b.w * 4, PixelFormat.Format32bppPArgb, pin.AddrOfPinnedObject()))
        using (var copy = new Bitmap(src))
        using (var ms = new MemoryStream()) { copy.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
      } finally { pin.Free(); }
    } finally { DeleteObject(hbm); }
  }
}`;

/** Mỗi tham số là một AUMID (đã qua validAumid); in một dòng JSON {aumid,name,png} cho mỗi id. */
export const ICON_SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
${ICON_CS}
'@
foreach($id in $args){
  $r=@('','')
  try { $r=[AiAumidIcon]::Read([string]$id, 64) } catch {}
  [Console]::Out.WriteLine((@{aumid=[string]$id;name=$r[0];png=$r[1]}|ConvertTo-Json -Compress))
}
`;

export interface AumidIconsDeps {
  /** Chạy script tra icon cho các AUMID, trả stdout (mỗi dòng một JSON). */
  run(aumids: string[]): Promise<string>;
  now?(): number;
  platform?: NodeJS.Platform;
}

const cleanName = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) : "");

/** data URL nếu đúng là PNG base64 trong trần kích thước (dữ liệu từ tiến trình con: không tin). */
export function pngUrl(v: unknown): string | undefined {
  if (typeof v !== "string" || !v.startsWith(PNG_MAGIC) || v.length > Math.ceil(ICON_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return undefined;
  return `data:image/png;base64,${v}`;
}

/** Thêm vào cuối Map (mới dùng nhất) và cắt mục cũ nhất khi vượt trần. */
function keep<V>(m: Map<string, V>, k: string, v: V, max: number) {
  m.delete(k);
  m.set(k, v);
  while (m.size > max) m.delete(m.keys().next().value as string);
}

export function createAumidIcons(d: AumidIconsDeps) {
  const now = d.now ?? Date.now;
  const platform = d.platform ?? process.platform;
  const ids = new Map<string, { aumid: string; toastName?: string }>();
  const cache = new Map<string, AppIconInfo & { at: number }>();
  const pending = new Map<string, { p: Promise<void>; done: () => void }>();
  const queue = new Map<string, { aumid: string; done: () => void }>();
  const listeners = new Set<() => void>();
  /** Khóa icon của trang web → ảnh và tên; `sitePng` nhớ icon thật đã thấy cho từng host. */
  const sites = new Map<string, AppIconInfo>();
  const sitePng = new Map<string, { url: string; key: string }>();
  let chain: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;

  const nameOf = (key: string): string | undefined => ids.get(key)?.toastName ?? cache.get(key)?.name;
  const fresh = (key: string) => {
    const c = cache.get(key);
    return c && (c.url || now() - c.at < ICON_NEGATIVE_TTL_MS) ? c : undefined;
  };

  const notifyNames = () => { for (const f of [...listeners]) { try { f(); } catch { /* người nghe lỗi không chặn lô sau */ } } };

  const runBatch = async (batch: Array<[string, { aumid: string; done: () => void }]>) => {
    const found = new Map<string, AppIconInfo>();
    try {
      for (const line of (await d.run(batch.map(([, b]) => b.aumid))).split("\n")) {
        try {
          const r = JSON.parse(line) as { aumid?: unknown; name?: unknown; png?: unknown };
          if (typeof r.aumid !== "string") continue;
          const url = pngUrl(r.png), name = cleanName(r.name);
          found.set(iconKeyOf(r.aumid), { ...(url ? { url } : {}), ...(name ? { name } : {}) });
        } catch { /* dòng rác */ }
      }
    } catch { /* PowerShell lỗi/quá hạn: nhớ rỗng như không tra được */ }
    let named = false;
    for (const [key, b] of batch) {
      const before = nameOf(key);
      // Đã có ảnh (prime trong lúc lô đang chạy) thì kết quả rỗng của lô không được đè lên.
      if (found.get(key)?.url || !cache.get(key)?.url) keep(cache, key, { ...found.get(key), at: now() }, MAX_CACHE);
      if (before === undefined && nameOf(key) !== undefined) named = true;
      pending.delete(key);
      b.done();
    }
    if (named) notifyNames();
  };

  const flush = () => {
    timer = undefined;
    const all = [...queue];
    queue.clear();
    // Lần lượt từng lô: không mở nhiều PowerShell cùng lúc.
    for (let i = 0; i < all.length; i += ICON_BATCH) { const batch = all.slice(i, i + ICON_BATCH); chain = chain.then(() => runBatch(batch)); }
  };

  /** Đảm bảo khóa đã có kết quả còn hạn (gộp các yêu cầu cùng lúc vào một lô). */
  const resolve = (key: string): Promise<void> => {
    const known = ids.get(key);
    if (!known || platform !== "win32" || fresh(key)) return Promise.resolve();
    let w = pending.get(key);
    if (!w) {
      let done!: () => void;
      const p = new Promise<void>((res) => { done = res; });
      w = { p, done };
      pending.set(key, w);
      queue.set(key, { aumid: known.aumid, done });
      if (!timer) { timer = setTimeout(flush, 20); timer.unref?.(); }
    }
    return w.p;
  };

  return {
    /** Ghi nhớ khóa → AUMID (không chạy gì). `toastName` = tên trên chính toast (đúng chữ hoa), được ưu tiên. */
    register(raw: string, toastName?: string): string | undefined {
      if (!validAumid(raw)) return undefined;
      const aumid = launchAumid(raw);
      const key = iconKeyOf(aumid);
      const name = cleanName(toastName) || ids.get(key)?.toastName;
      keep(ids, key, { aumid, ...(name ? { toastName: name } : {}) }, MAX_IDS);
      return key;
    },
    nameOf,
    /**
     * Nhận kết quả tiến trình đọc thông báo đã tra sẵn (đến TRƯỚC dòng thông báo): thẻ đầu tiên đã có đúng icon,
     * không phải chạy thêm PowerShell. Ảnh rỗng cũng nhớ (app không có icon: vẽ biểu tượng ngay, 10 phút sau tra lại).
     */
    prime(aumid: string, raw: { name?: unknown; png?: unknown }): void {
      // Mục "!App" ẩn của Edge: ảnh shell trả là trang giấy trắng, không nhận.
      if (!validAumid(aumid) || launchAumid(aumid) !== aumid) return;
      const key = iconKeyOf(aumid), url = pngUrl(raw.png), name = cleanName(raw.name);
      if (!url && cache.get(key)?.url) return;
      if (!ids.has(key)) keep(ids, key, { aumid }, MAX_IDS);
      const before = nameOf(key);
      keep(cache, key, { ...(url ? { url } : {}), ...(name ? { name } : {}), at: now() }, MAX_CACHE);
      queue.delete(key);
      pending.get(key)?.done();
      pending.delete(key);
      if (before === undefined && nameOf(key) !== undefined) notifyNames();
    },
    /**
     * Khóa icon của một trang web. `png` (data URL, icon Edge đã lưu) thay ô hình tự vẽ và cho khóa KHÁC,
     * để giao diện đã nhớ ô hình vẫn tải ảnh mới. Trang có logo vectơ (`Site.logo`) không lấy icon Edge.
     */
    site(host: string, png?: string): string {
      // Trang có logo vectơ riêng: icon Edge lưu chỉ 16–32px, phóng lên bị mờ.
      if (siteOfHost(host)?.logo) png = undefined;
      // Băm ảnh một lần lúc nhận (hàm này được gọi lại mỗi lần vẽ danh sách hộp thư).
      const changed = !!png?.startsWith("data:image/png;base64,") && sitePng.get(host)?.url !== png;
      if (changed) keep(sitePng, host, { url: png!, key: iconKeyOf(`web:${host}:${sha256Hex(png!)}`) }, MAX_CACHE);
      const real = sitePng.get(host);
      const key = real?.key ?? iconKeyOf(`web:${host}`);
      keep(sites, key, { url: real?.url ?? siteTileUrl(host), name: siteName(host) }, MAX_IDS);
      // Ảnh thật vừa có (có thể đến muộn): hộp thư vẽ lại để đổi khóa icon.
      if (changed) notifyNames();
      return key;
    },
    /** Tra trước ở nền (không chờ). */
    warm(key: string): void { void resolve(key); },
    async get(key: string): Promise<AppIconInfo> {
      const site = sites.get(key);
      if (site) return { ...site };
      await resolve(key);
      const url = cache.get(key)?.url, name = nameOf(key);
      return { ...(url ? { url } : {}), ...(name ? { name } : {}) };
    },
    /** Gọi khi vừa có thêm tên app hoặc icon trang (để hộp thư vẽ lại). Trả hàm hủy. */
    onNames(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; },
  };
}

/** Bản dùng chung của app. writeScript/runPs chỉ được gọi khi thật sự cần tra. */
export const appIcons = createAumidIcons({ run: async (aumids) => runPs(writeScript("aumid-icons.ps1", ICON_SCRIPT), aumids, 20_000) });
