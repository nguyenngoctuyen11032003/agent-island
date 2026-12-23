import { consentWatch, isConsentLine, type ConsentWatch } from "./consent-watch";
import { parseForeground, powershellForegroundProbe, type ForegroundProbe, type ProbeStartOptions } from "./foreground";

/**
 * Dồn nhiều người nghe vào MỘT tiến trình dò cửa sổ tiền cảnh (trước đây fullscreen-watch và profile-foreground mỗi bên một PowerShell).
 * - Tiến trình khởi động lười khi có người nghe đầu tiên, dừng khi người cuối rời đi.
 * - Dòng cuối được lưu và phát lại cho người đến sau (probe chỉ in khi dữ liệu đổi).
 * - Nhịp = nhỏ nhất trong các người nghe; đổi nhịp thì khởi động lại probe một lần.
 * - Probe chết: mọi người nghe nhận onExit (mỗi bên tự lùi dần và đăng ký lại, lần đăng ký đầu sẽ dựng probe mới).
 */
export function createSharedProbe(inner: ForegroundProbe, consent?: ConsentWatch): ForegroundProbe & { lastLine(): string | undefined } {
  interface Sub { opts: ProbeStartOptions; onLine(l: string): void; onExit(e: Error): void }
  const subs = new Set<Sub>();
  let stopInner: (() => void) | undefined;
  let running = 0;
  let last: string | undefined;
  let gen = 0;

  const want = () => { let m = Infinity; for (const s of subs) m = Math.min(m, s.opts.intervalMs); return m; };
  const stopNow = () => { const s = stopInner; stopInner = undefined; running = 0; gen++; consent?.down(); try { s?.(); } catch { /* đã chết */ } };
  const launch = () => {
    const iv = want();
    const my = ++gen;
    running = iv;
    const stop = inner.start({ intervalMs: iv },
      (line) => { if (my !== gen) return; if (isConsentLine(line)) { consent?.changed(); return; } last = line; for (const s of [...subs]) { try { s.onLine(line); } catch { /* người nghe hỏng */ } } },
      (err) => {
        if (my !== gen) return;
        stopInner = undefined; running = 0; last = undefined; consent?.down();
        const all = [...subs]; subs.clear();
        for (const s of all) { try { s.onExit(err); } catch { /* bỏ qua */ } }
      });
    if (my === gen) stopInner = stop; else stop();
  };

  return {
    lastLine: () => last,
    start(opts, onLine, onExit) {
      const sub: Sub = { opts, onLine, onExit };
      subs.add(sub);
      if (!stopInner) { last = undefined; launch(); }
      else if (want() < running) { stopNow(); launch(); }
      else if (last !== undefined) { const l = last; queueMicrotask(() => { if (subs.has(sub) && last === l) { try { onLine(l); } catch { /* bỏ qua */ } } }); }
      return () => {
        if (!subs.delete(sub)) return;
        if (subs.size === 0) { stopNow(); last = undefined; }
      };
    },
  };
}

let shared: ReturnType<typeof createSharedProbe> | undefined;
/** Cửa sổ đang ở trước mặt theo mẫu cuối của bộ dò dùng chung (null = bộ dò không chạy hoặc không có cửa sổ). */
export function foregroundWindowNow(): { hwnd: number; pid: number; exe: string } | null {
  const l = shared?.lastLine();
  const w = l ? parseForeground(l) : undefined;
  return w?.facts && w.window && !w.facts.ignored ? { ...w.window, exe: w.facts.exe } : null;
}
/** Probe PowerShell dùng chung cho cả app (một tiến trình). */
export function sharedForegroundProbe(): ForegroundProbe {
  return (shared ??= createSharedProbe(powershellForegroundProbe(), consentWatch));
}
