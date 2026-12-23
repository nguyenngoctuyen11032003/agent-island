# Cửa sổ Win32 THẬT (WinForms) làm đích cho scripts/cu/native.mjs: ô chữ, ô mật khẩu, nút Gửi. Điều khiển qua stdin (state | hang <ms> | min | quit), trả JSON qua stdout.
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Threading; using System.Windows.Forms; using System.Runtime.InteropServices; using System.Text;
public class CuNative : Form {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  TextBox box = new TextBox(), pw = new TextBox(); Button send = new Button(), plain = new Button(); int sent = 0, saved = 0, esc = 0; string title;
  CuNative(string t) {
    title = t; Text = t; TopMost = true; StartPosition = FormStartPosition.Manual; Location = new Point(80, 80); ClientSize = new Size(560, 330); KeyPreview = true;
    box.Multiline = true; box.AcceptsReturn = true; box.SetBounds(20, 20, 520, 160); box.AccessibleName = "Nhập tin nhắn"; box.Font = new Font("Segoe UI", 12);
    pw.UseSystemPasswordChar = true; pw.SetBounds(20, 200, 300, 30); pw.AccessibleName = "Mật khẩu";
    send.Text = "Gửi"; send.SetBounds(20, 260, 120, 44); send.Click += delegate { sent++; }; plain.Text = "Lưu"; plain.SetBounds(180, 260, 120, 44); plain.Click += delegate { saved++; };
    Controls.Add(box); Controls.Add(pw); Controls.Add(send); Controls.Add(plain); KeyDown += delegate(object o, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) esc++; };
    // Lần hiện đầu tiên của một tiến trình theo cờ của bên mở nó (ở đây là "ẩn" để giấu bảng lệnh): phải hiện lại lần nữa, nếu không cửa sổ vô hình.
    Shown += delegate { ShowWindow(Handle, 5); ShowWindow(Handle, 5); Activate(); box.Focus(); new Thread(Loop) { IsBackground = true }.Start(); };
  }
  static string Q(string s) { var b = new StringBuilder("\""); foreach (char c in s) b.Append(c < 32 || c > 126 || c == '"' || c == '\\' ? "\\u" + ((int)c).ToString("x4") : c.ToString()); return b.Append('"').ToString(); }
  static string R(Control c) { var r = c.RectangleToScreen(c.ClientRectangle); return "[" + (r.X + r.Width / 2) + "," + (r.Y + r.Height / 2) + "]"; }
  void Loop() {
    Console.Out.WriteLine("ready"); string l;
    while ((l = Console.In.ReadLine()) != null) {
      var a = l.Trim().Split(' ');
      if (a[0] == "hang") { int ms = int.Parse(a[1]); BeginInvoke((Action)(() => Thread.Sleep(ms))); Console.Out.WriteLine("{\"ok\":true}"); }
      else if (a[0] == "min") { Invoke((Action)(() => { WindowState = FormWindowState.Minimized; })); Console.Out.WriteLine("{\"ok\":true}"); }
      else if (a[0] == "reset") { Invoke((Action)(() => { box.Clear(); pw.Clear(); sent = saved = esc = 0; Activate(); box.Focus(); })); Console.Out.WriteLine("{\"ok\":true}"); }
      else if (a[0] == "state") { string s = ""; Invoke((Action)(() => { s = "{\"text\":" + Q(box.Text) + ",\"pw\":" + pw.Text.Length + ",\"sent\":" + sent + ",\"saved\":" + saved + ",\"esc\":" + esc + ",\"min\":" + (WindowState == FormWindowState.Minimized ? "true" : "false") + ",\"dpi\":" + (int)CreateGraphics().DpiX + ",\"at\":{\"box\":" + R(box) + ",\"pw\":" + R(pw) + ",\"send\":" + R(send) + ",\"save\":" + R(plain) + "}}"; })); Console.Out.WriteLine(s); }
      else break;
    }
    Environment.Exit(0);
  }
  public static void Go(string t) { SetProcessDpiAwarenessContext(new IntPtr(-4)); Application.EnableVisualStyles(); Application.Run(new CuNative(t)); }
}
"@
[CuNative]::Go($args[0])
