import { spawn as nodeSpawn } from "node:child_process";
import type { SymbiButton, SymbiShape } from "../../core/symbi/types";
import { writeScript } from "../modules/ps";
import { INPUT_SCRIPT } from "./input-script";

/** Giữ tiến trình nghe chuột / đổi con trỏ sống, tự chạy lại khi chết ngoài ý muốn. Nội dung script: input-script.ts. */
export type SymbiSignal = { kind: "button"; button: SymbiButton; down: boolean } | { kind: "wheel"; notches: number } | { kind: "shape"; shape: SymbiShape } | { kind: "volume" } | { kind: "cursors"; on: boolean } | { kind: "above"; on: boolean };
/** một khung hình thú cưng làm hình con trỏ: ảnh vuông n px, điểm trỏ (hx, hy), điểm ảnh BGRA từ dòng dưới lên */
export interface CursorPicture { n: number; hx: number; hy: number; px: Uint8Array }

const BUTTON: Record<string, SymbiButton> = { L: "left", R: "right", M: "middle" };
const SHAPE: Record<string, SymbiShape> = { a: "arrow", t: "text", w: "wait", h: "hidden" };

export function parseSignal(line: string): SymbiSignal | null {
  const s = line.trim();
  let m = /^([LRM])([01])$/.exec(s);
  if (m) return { kind: "button", button: BUTTON[m[1]!]!, down: m[2] === "1" };
  m = /^W (-?\d{1,5})$/.exec(s);
  if (m) return { kind: "wheel", notches: Math.max(-10, Math.min(10, Number(m[1]) / 120)) };
  m = /^C ([atwh])$/.exec(s);
  if (m) return { kind: "shape", shape: SHAPE[m[1]!]! };
  if (s === "V") return { kind: "volume" };
  m = /^A ([01])$/.exec(s);
  if (m) return { kind: "above", on: m[1] === "1" };
  m = /^K ([01])$/.exec(s);
  return m ? { kind: "cursors", on: m[1] === "1" } : null;
}

export interface InputProcess {
  stdout: { setEncoding(e: "utf8"): unknown; on(ev: "data", fn: (c: string) => void): unknown };
  stderr: { on(ev: "data", fn: (c: unknown) => void): unknown };
  stdin: { on(ev: "error", fn: () => void): unknown; write(s: string): unknown; end(): unknown };
  on(ev: "exit", fn: (code: number | null) => void): unknown;
  on(ev: "error", fn: (e: Error) => void): unknown;
}
export interface InputOptions {
  onSignal(s: SymbiSignal): void;
  /** trả bộ con trỏ gốc bằng một tiến trình riêng: dùng khi tiến trình chính chết mà chưa kịp trả */
  restore?(): void;
  log?(m: string): void;
  spawn?: () => InputProcess;
  platform?: NodeJS.Platform;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}
export interface SymbiInput {
  /** nghe chuột cho thú cưng */
  watch(on: boolean): void;
  /** giấu con trỏ, thay bằng chấm mờ trong ô cỡ này (px); null = trả con trỏ gốc */
  cursors(size: number | null): void;
  /** thú cưng đã đứng vào chỗ con trỏ: dừng tay thì chấm mờ cũng tan */
  near(on: boolean): void;
  /** vẽ thú cưng bằng hình con trỏ; xong khi Windows đã nhận khung. null = thôi */
  picture(p: CursorPicture | null): Promise<void>;
  /** đặt lại (Windows tự nạp lại bộ gốc sau khi mở khóa, đổi màn hình) */
  reapply(): void;
  dispose(): void;
  running(): boolean;
}

const MAX_RESTARTS = 5, RESTART_WINDOW_MS = 120_000;

export function createSymbiInput(o: InputOptions): SymbiInput {
  const platform = o.platform ?? process.platform, now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms)), clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const spawnProc = o.spawn ?? (() => nodeSpawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", writeScript("symbi-input.ps1", INPUT_SCRIPT)], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }) as unknown as InputProcess);
  /** bộ con trỏ của ta có thể còn trên máy; chỉ hết khi tiến trình phụ báo đã trả hoặc thoát êm */
  let dirty = false;
  const recover = () => { if (!dirty) return; dirty = false; o.restore?.(); };
  let proc: InputProcess | null = null, watching = false, set: number | null = null, close = false, riding = false, took: (() => void) | null = null, restart: unknown = null, crashes: number[] = [], disposed = false;

  const wanted = () => !disposed && (watching || set !== null);
  const say = (s: string) => { try { proc?.stdin.write(s + "\n"); } catch { /* tiến trình đã thoát */ } };
  const curLine = () => `cur ${set ?? 0}`;

  function launch(): void {
    restart = null;
    if (!wanted() || proc) return;
    let p: InputProcess;
    try { p = spawnProc(); } catch (e) { o.log?.(`symbi: không chạy được (${(e as Error).message})`); died(); return; }
    proc = p;
    let buf = "", dead = false;
    const end = (why: string) => { if (dead) return; dead = true; if (proc !== p) return; proc = null; riding = false; took?.(); o.onSignal({ kind: "above", on: false }); if (wanted()) { o.log?.(`symbi: ${why}`); died(); } };
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c) => {
      if (proc !== p) return;
      buf += c; if (buf.length > 8192) buf = "";
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (line.trim() === "I") { took?.(); continue; }
        if (line.startsWith("E")) { o.log?.(`symbi: lỗi Windows ${line.slice(1).trim()}`); continue; }
        const s = parseSignal(line);
        if (s?.kind === "cursors") dirty = s.on;
        if (s) try { o.onSignal(s); } catch (e) { o.log?.(`symbi: ${(e as Error).message}`); }
      }
    });
    p.stderr.on("data", () => { /* im lặng */ });
    p.stdin.on("error", () => { /* tiến trình đã thoát */ });
    p.on("error", (e) => end(`lỗi tiến trình: ${e.message}`));
    p.on("exit", (code) => { if (set === null) { if (code === 0) dirty = false; else recover(); } end(`tiến trình thoát (mã ${code ?? "?"})`); });
    if (watching) say("watch 1");
    if (set !== null) { dirty = true; say(curLine()); if (close) say("near 1"); }
  }
  function died(): void {
    const t = now();
    crashes = crashes.filter((x) => t - x < RESTART_WINDOW_MS); crashes.push(t);
    if (crashes.length > MAX_RESTARTS) { o.log?.("symbi: lỗi liên tục, tạm dừng tới lần bật lại"); recover(); return; }
    if (restart === null) restart = setTimer(launch, 1000 * 2 ** (crashes.length - 1));
  }
  /** đóng stdin chứ không giết: tiến trình tự trả con trỏ rồi mới thoát */
  function stop(): void {
    if (restart !== null) { clearTimer(restart); restart = null; }
    const p = proc; proc = null;
    if (p) try { p.stdin.end(); } catch { /* đã thoát */ }
  }
  const sync = () => { if (platform !== "win32") return; if (!wanted()) { stop(); return; } if (!proc && restart === null) { crashes = []; launch(); } };

  return {
    watch(on) { if (on === watching) return; watching = on; if (proc && wanted()) say(on ? "watch 1" : "watch 0"); sync(); },
    cursors(c) {
      if (c === set) return;
      set = c;
      if (proc && wanted()) { if (set !== null) dirty = true; say(curLine()); }
      else if (!proc && set === null) recover();
      sync();
    },
    near(on) { if (on === close) return; close = on; if (proc && set !== null) say(on ? "near 1" : "near 0"); },
    picture(pic) {
      if (!proc) return Promise.resolve();
      if (!pic) { if (riding) { riding = false; say("img 0"); } return Promise.resolve(); }
      riding = dirty = true;
      return new Promise((done) => {
        const t = setTimeout(() => took?.(), 250);
        took = () => { clearTimeout(t); took = null; done(); };
        say(`img ${pic.n} ${pic.hx} ${pic.hy} ${Buffer.from(pic.px.buffer, pic.px.byteOffset, pic.px.byteLength).toString("base64")}`);
      });
    },
    reapply() { if (proc && set !== null) say(curLine()); },
    dispose() { disposed = true; if (!proc) recover(); stop(); },
    running: () => proc !== null,
  };
}
