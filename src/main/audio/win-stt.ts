import { primeExe } from "../profiles/native-probe";
import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TranscriptAcc, formatDictation, type WinSttInfo, type WinSttReason } from "../../core/voice-engine";
import { parseWinSttLine, winSttReason } from "../../core/win-stt-protocol";
import { DATA_DIR } from "../paths";

/**
 * Nhận dạng giọng nói CÓ SẴN của Windows (Windows.Media.SpeechRecognition), không phải tải mô hình.
 *
 * Giới hạn đã kiểm trên Windows 11 thật (xem NOTES/voice-better.md):
 *  - Chỉ chạy với ngôn ngữ mà Windows có gói giọng nói (vi-VN thường KHÔNG có nếu Windows đặt tiếng Anh).
 *  - Cần người dùng bật "Nhận dạng giọng nói trực tuyến" (Cài đặt Windows › Quyền riêng tư › Giọng nói); khi đó âm thanh đi qua dịch vụ Microsoft.
 *    App KHÔNG tự bật cài đặt này: chưa bật thì báo `privacy` và hướng dẫn người dùng.
 *  - WinRT cần "event handler" của luồng nền, PowerShell 5.1 không đăng ký được sự kiện WinRT, nên dùng một helper .exe nhỏ
 *    biên dịch từ mã C# nhúng bên dưới bằng csc.exe CÓ SẴN của .NET Framework (≈ 0,3 s, một lần, lưu cache). Không thêm phụ thuộc nào.
 *
 * Giao thức helper: stdin "start" | "stop" | "quit"; stdout mỗi dòng một JSON {"t":..., "x":...}.
 */
export const WINSTT_SOURCE = String.raw`using System;
using System.Reflection;
using System.Text;
using System.Threading;

static class WinStt {
  static readonly object L = new object();
  static void Emit(string type, string text) {
    var sb = new StringBuilder("{\"t\":\"" + type + "\",\"x\":\"");
    foreach (var c in text ?? "") { if (c=='"'||c=='\\') sb.Append('\\').Append(c); else if (c<' ') sb.Append(' '); else sb.Append(c); }
    sb.Append("\"}");
    lock (L) { Console.Out.WriteLine(sb.ToString()); Console.Out.Flush(); }
  }
  static Type WT(string n, string asm) { return Type.GetType(n + ", " + asm + ", ContentType=WindowsRuntime"); }
  static object P(object o, string name) { return o.GetType().GetProperty(name).GetValue(o, null); }
  static Type asyncInfo;
  static object Wait(object op, Type ret, int ms) {
    var st = asyncInfo.GetProperty("Status"); var end = DateTime.UtcNow.AddMilliseconds(ms);
    while ((int)st.GetValue(op, null) == 0) { if (DateTime.UtcNow > end) throw new TimeoutException("timeout"); Thread.Sleep(10); }
    if ((int)st.GetValue(op, null) == 3) throw new Exception("async-error");
    var gr = ret.GetMethod("GetResults");
    return gr == null ? null : gr.Invoke(op, null);
  }
  static object Run(object o, string m, int ms) { var mi = o.GetType().GetMethod(m, Type.EmptyTypes); return Wait(mi.Invoke(o, null), mi.ReturnType, ms); }
  public static void OnHyp(object s, object e) { try { Emit("partial", (string)P(P(e, "Hypothesis"), "Text")); } catch (Exception x) { Emit("error", "hyp:" + x.GetBaseException().Message); } }
  public static void OnRes(object s, object e) { try { var r = P(e, "Result"); var t = (string)P(r, "Text"); if ((int)P(r, "Status") == 0 && !string.IsNullOrEmpty(t)) Emit("final", t); } catch (Exception x) { Emit("error", "res:" + x.GetBaseException().Message); } }
  public static void OnDone(object s, object e) { try { Emit("done", P(e, "Status").ToString()); } catch (Exception x) { Emit("error", "done:" + x.GetBaseException().Message); } }
  static void Hook(object target, string evt, string method) {
    var add = target.GetType().GetMethod("add_" + evt);
    add.Invoke(target, new object[] { Delegate.CreateDelegate(add.GetParameters()[0].ParameterType, typeof(WinStt).GetMethod(method)) });
  }
  static void Main(string[] a) {
    Console.OutputEncoding = new UTF8Encoding(false);
    string tag = a.Length > 0 ? a[0] : "en-US";
    object r, cs;
    asyncInfo = WT("Windows.Foundation.IAsyncInfo", "Windows.Foundation");
    try {
      var lang = Activator.CreateInstance(WT("Windows.Globalization.Language", "Windows.Globalization"), tag);
      r = Activator.CreateInstance(WT("Windows.Media.SpeechRecognition.SpeechRecognizer", "Windows.Media"), lang);
    } catch (Exception) { Emit("error", "lang-unavailable:" + tag); return; }
    try {
      var res = Run(r, "CompileConstraintsAsync", 20000);
      if ((int)P(res, "Status") != 0) { Emit("error", "compile:" + P(res, "Status")); return; }
      cs = P(r, "ContinuousRecognitionSession");
      Hook(r, "HypothesisGenerated", "OnHyp");
      Hook(cs, "ResultGenerated", "OnRes");
      Hook(cs, "Completed", "OnDone");
    } catch (Exception e) { Emit("error", "init:" + e.GetBaseException().Message); return; }
    Emit("ready", tag);
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      line = line.Trim(new char[] { (char)0xFEFF, ' ', '\r', '\n', '\t' });
      try {
        if (line == "start") { Run(cs, "StartAsync", 20000); Emit("started", ""); }
        else if (line == "stop") { Run(cs, "StopAsync", 20000); Emit("stopped", ""); }
        else if (line == "quit") break;
      } catch (Exception e) { Emit("error", "run:" + e.GetBaseException().Message); }
    }
    try { Run(cs, "StopAsync", 2000); } catch (Exception) { }
  }
}
`;

/** Ngôn ngữ app → các thẻ ngôn ngữ Windows thử lần lượt. */
export const WIN_LANG_TAGS: Record<"vi" | "en", string[]> = { vi: ["vi-VN"], en: ["en-US", "en-GB", "en-AU", "en-CA", "en-IN"] };
const HELPER_IDLE_MS = 30_000;

const cscPath = () => {
  const root = process.env.SystemRoot || "C:\\Windows";
  for (const f of ["Framework64", "Framework"]) { const p = join(root, "Microsoft.NET", f, "v4.0.30319", "csc.exe"); if (existsSync(p)) return p; }
  return null;
};

/** Người dùng đã bật "Nhận dạng giọng nói trực tuyến" của Windows chưa (chỉ ĐỌC registry, không ghi). */
export function onlineSpeechAccepted(): Promise<boolean> {
  return new Promise((res) => {
    execFile(join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe"),
      ["query", "HKCU\\Software\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy", "/v", "HasAccepted"], { windowsHide: true, timeout: 5000 },
      (e, out) => res(!e && /HasAccepted\s+REG_DWORD\s+0x1\b/i.test(out)));
  });
}

export type SttEmit = (ev: { type: "stt"; kind: "text" | "done" | "error" | "state"; text?: string; reason?: WinSttReason; state?: "starting" | "listening" | "stopped" }) => void;

export function createWinStt(emit: SttEmit, opts: { dir?: string } = {}) {
  const dir = opts.dir ?? join(DATA_DIR, "voice", "winstt");
  let exePromise: Promise<string | null> | null = null;
  const probeCache = new Map<string, { at: number; info: WinSttInfo; tag?: string }>();

  /** Biên dịch helper nếu chưa có bản đúng mã nguồn. null nếu máy không có csc.exe. */
  function ensureExe(): Promise<string | null> {
    if (process.platform !== "win32") return Promise.resolve(null);
    exePromise ??= new Promise<string | null>((resolve) => {
      const csc = cscPath();
      if (!csc) return resolve(null);
      const hash = createHash("sha256").update(WINSTT_SOURCE).digest("hex").slice(0, 10);
      const exe = join(dir, `winstt-${hash}.exe`);
      if (existsSync(exe)) return resolve(exe);
      try {
        mkdirSync(dir, { recursive: true });
        for (const f of readdirSync(dir)) if (/^winstt-.*\.(exe|cs)$/.test(f)) rmSync(join(dir, f), { force: true });
      } catch { /* thư mục chưa ghi được */ }
      const src = join(dir, `winstt-${hash}.cs`);
      try {
        writeFileSync(src, WINSTT_SOURCE, "utf8");
        execFile(csc, ["/nologo", "/target:exe", `/out:${exe}`, src], { windowsHide: true, timeout: 60_000 }, (e) => { rmSync(src, { force: true }); if (e || !existsSync(exe)) resolve(null); else primeExe(exe, ["x"], () => resolve(exe)); });
      } catch { resolve(null); }
    });
    return exePromise;
  }

  /** Mở helper, chờ "ready" hoặc "error". */
  function openHelper(exe: string, tag: string): Promise<{ proc: ChildProcessWithoutNullStreams; error?: string }> {
    return new Promise((resolve) => {
      const proc = spawn(exe, [tag], { windowsHide: true });
      let buf = "", settled = false;
      const done = (error?: string) => { if (settled) return; settled = true; clearTimeout(t); resolve({ proc, error }); };
      const t = setTimeout(() => { try { proc.kill(); } catch { /* đã thoát */ } done("helper-timeout"); }, 12_000);
      proc.on("error", () => done("helper-spawn"));
      proc.on("exit", () => done("helper-exit"));
      proc.stdout.setEncoding("utf8");
      const onLine = (l: string) => { const ev = parseWinSttLine(l); if (!ev || settled) return; if (ev.t === "ready") done(); else if (ev.t === "error") done(ev.x); };
      proc.stdout.on("data", (d: string) => { buf += d; let i: number; while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    });
  }

  /** Windows có dùng được cho `lang` không (không bật mic, không phát âm thanh). Cache 5 phút. */
  async function probe(lang: "vi" | "en"): Promise<WinSttInfo & { tag?: string }> {
    if (process.platform !== "win32") return { available: false, reason: "platform" };
    const hit = probeCache.get(lang);
    if (hit && Date.now() - hit.at < 5 * 60_000) return { ...hit.info, tag: hit.tag };
    const set = (info: WinSttInfo, tag?: string) => { probeCache.set(lang, { at: Date.now(), info, tag }); return { ...info, tag }; };
    if (!(await onlineSpeechAccepted())) {
      // Kể cả khi chưa bật chính sách, vẫn kiểm ngôn ngữ để hướng dẫn đúng việc cần làm trước.
      const exe0 = await ensureExe();
      if (!exe0) return set({ available: false, reason: "helper" });
      for (const tag of WIN_LANG_TAGS[lang]) {
        const h = await openHelper(exe0, tag);
        try { h.proc.stdin.write("quit\n"); h.proc.kill(); } catch { /* đã thoát */ }
        if (!h.error) return set({ available: false, reason: "privacy" }, tag);
      }
      return set({ available: false, reason: "lang" });
    }
    const exe = await ensureExe();
    if (!exe) return set({ available: false, reason: "helper" });
    let last: WinSttReason = "lang";
    for (const tag of WIN_LANG_TAGS[lang]) {
      const h = await openHelper(exe, tag);
      try { h.proc.stdin.write("quit\n"); h.proc.kill(); } catch { /* đã thoát */ }
      if (!h.error) return set({ available: true }, tag);
      last = winSttReason(h.error);
    }
    return set({ available: false, reason: last });
  }

  /* ---- phiên đọc chính tả đang chạy ---- */
  type Sess = { proc: ChildProcessWithoutNullStreams; tag: string; acc: TranscriptAcc; idle?: ReturnType<typeof setTimeout>; listening: boolean };
  let sess = null as Sess | null;
  const closeSess = () => { const s = sess; sess = null; if (!s) return; if (s.idle) clearTimeout(s.idle); try { s.proc.stdin.write("quit\n"); } catch { /* đã đóng */ } setTimeout(() => { try { s.proc.kill(); } catch { /* đã thoát */ } }, 500).unref?.(); };

  async function start(lang: "vi" | "en"): Promise<{ ok: true; tag: string } | { ok: false; reason: WinSttReason; message: string }> {
    const info = await probe(lang);
    if (!info.available || !info.tag) return { ok: false, reason: info.reason ?? "helper", message: `engine-unavailable:${info.reason ?? "helper"}` };
    const exe = await ensureExe();
    if (!exe) return { ok: false, reason: "helper", message: "no-helper" };
    if (sess && sess.tag !== info.tag) closeSess();
    if (sess?.idle) { clearTimeout(sess.idle); sess.idle = undefined; }
    emit({ type: "stt", kind: "state", state: "starting" });
    if (!sess) {
      const h = await openHelper(exe, info.tag);
      if (h.error) { try { h.proc.kill(); } catch { /* đã thoát */ } return { ok: false, reason: winSttReason(h.error), message: h.error }; }
      const s = { proc: h.proc, tag: info.tag, acc: new TranscriptAcc(), listening: false } as Sess;
      sess = s;
      let buf = "";
      h.proc.on("exit", () => { if (sess === s) { sess = null; if (s.listening) emit({ type: "stt", kind: "error", reason: "helper", text: "helper-exit" }); } });
      h.proc.stdout.on("data", (d: string) => {
        buf += d; let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const ev = parseWinSttLine(buf.slice(0, i)); buf = buf.slice(i + 1);
          if (!ev) continue;
          if (ev.t === "partial") { s.acc.pushPartial(ev.x); emit({ type: "stt", kind: "text", text: formatDictation(s.acc.text()) }); }
          else if (ev.t === "final") { s.acc.pushFinal(ev.x); emit({ type: "stt", kind: "text", text: formatDictation(s.acc.text()) }); }
          else if (ev.t === "started") { s.listening = true; emit({ type: "stt", kind: "state", state: "listening" }); }
          else if (ev.t === "done") { if (s.listening) { s.listening = false; emit({ type: "stt", kind: "done", text: formatDictation(s.acc.finalText()) }); } }
          else if (ev.t === "error") { s.listening = false; emit({ type: "stt", kind: "error", reason: winSttReason(ev.x), text: ev.x }); }
        }
      });
    }
    const s = sess!;
    s.acc.reset();
    return new Promise((resolve) => {
      const onData = (d: string) => {
        if (d.includes('"t":"started"')) { s.proc.stdout.off("data", onData); clearTimeout(to); resolve({ ok: true, tag: info.tag! }); }
        else if (d.includes('"t":"error"')) { s.proc.stdout.off("data", onData); clearTimeout(to); const m = /"x":"([^"]*)/.exec(d)?.[1] ?? "start-failed"; closeSess(); resolve({ ok: false, reason: winSttReason(m), message: m }); }
      };
      const to = setTimeout(() => { s.proc.stdout.off("data", onData); closeSess(); resolve({ ok: false, reason: "helper", message: "start-timeout" }); }, 15_000);
      s.proc.stdout.on("data", onData);
      s.proc.stdin.write("start\n");
    });
  }

  /** Dừng và trả chữ cuối cùng. Helper được giữ ấm HELPER_IDLE_MS để lần sau bấm mic bắt đầu ngay. */
  async function stop(): Promise<string> {
    const s = sess;
    if (!s) return "";
    await new Promise<void>((resolve) => {
      const to = setTimeout(() => { s.proc.stdout.off("data", onData); resolve(); }, 3000);
      const onData = (d: string) => { if (d.includes('"t":"stopped"') || d.includes('"t":"error"')) { s.proc.stdout.off("data", onData); clearTimeout(to); setTimeout(resolve, 150); } };
      s.proc.stdout.on("data", onData);
      try { s.proc.stdin.write("stop\n"); } catch { clearTimeout(to); resolve(); }
    });
    s.listening = false;
    const text = formatDictation(s.acc.finalText());
    s.idle = setTimeout(() => { if (sess === s) closeSess(); }, HELPER_IDLE_MS);
    s.idle.unref?.();
    emit({ type: "stt", kind: "state", state: "stopped" });
    return text;
  }

  return { probe, start, stop, cancel() { closeSess(); }, dispose() { closeSess(); }, clearCache() { probeCache.clear(); }, ensureExe };
}
