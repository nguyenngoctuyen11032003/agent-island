/**
 * Máy khách của helper PowerShell thường trú (helper-script.ts). Giao thức theo dòng ASCII; mỗi yêu cầu có id và hạn chót riêng.
 * Chỉ nói chuyện qua `Transport` (thật: spawnPs; test: đối tượng giả), nên toàn bộ logic ghép id/timeout/đóng đều kiểm được không cần PowerShell.
 */
export interface Transport {
  write(line: string): void;
  onLine(cb: (line: string) => void): void;
  onExit(cb: () => void): void;
  kill(): void;
}

export class HelperError extends Error {
  constructor(message: string, readonly kind: "timeout" | "closed" | "failed" | "protocol") { super(message); }
}

export type HelperReply = { ok: boolean; why?: string } & Record<string, unknown>;

export interface HelperClient {
  readonly alive: boolean;
  /**
   * Số lệnh KHÁC `state` đã gửi mà helper chưa trả lời. Helper xử lý TUẦN TỰ từng dòng: khi > 0 thì lệnh `state` của poll sẽ xếp hàng phía sau lệnh dài hợp lệ
   * (hold_key tới 10 s, quét UIA 3,5 s, warm ~2 s) và quá hạn oan, nên bên dò (poll) phải bỏ qua lúc này thay vì kết luận helper chết.
   */
  readonly inflight?: number;
  call(cmd: string, args?: ReadonlyArray<string | number>, timeoutMs?: number): Promise<HelperReply>;
  /**
   * Phím (mã VK) và nút chuột CÓ THỂ còn bị giữ nếu helper chết lúc này; null = không giữ gì. Đọc trong onExit để biết có phải mở helper mới nhả giúp không
   * (tiến trình helper bị tắt đột ngột thì không kịp tự nhả: Ctrl/chuột trái sẽ kẹt trên máy người dùng).
   */
  readonly leftHeld?: number[] | null;
  /** Dừng khẩn cấp: đi thẳng vào luồng đọc của helper, KHÔNG xếp hàng sau lệnh đang chạy. Helper nhả hết phím/chuột và từ chối mọi đầu vào từ đó về sau (phải mở helper mới). */
  halt?(): void;
  /** Helper chủ động báo (không phải trả lời một lệnh): "escape" = người dùng nhấn Esc hai lần liền. */
  onEvent?(cb: (name: string) => void): void;
  close(): void;
  onExit(cb: () => void): void;
}

/** Dòng dừng khẩn (xem helper-script.ts) và id của dòng sự kiện helper tự gửi. */
export const HALT_LINE = "!halt";
const EVENT_ID = "!";

/** Đợi helper tự nhả phím/chuột và thoát ngần này trước khi giết hẳn. */
export const CLOSE_GRACE_MS = 2500;
/** Phần của ChildProcess cần để đóng êm (test dùng đối tượng giả). */
export interface HelperProcess { stdin: { write(l: string): unknown; end(): unknown }; kill(): unknown; once(ev: "exit", cb: () => void): unknown; exitCode?: number | null }
/** Đóng helper mà KHÔNG để kẹt phím/chuột: dừng khẩn → đóng đường vào (helper nhả hết rồi tự thoát) → quá hạn mới giết. */
export function closeHelperProcess(p: HelperProcess): void {
  try { p.stdin.write(`${HALT_LINE}\n`); } catch { /* đường vào đã hỏng */ }
  try { p.stdin.end(); } catch { /* đã đóng */ }
  if (typeof p.exitCode === "number") return;
  const timer = setTimeout(() => { try { p.kill(); } catch { /* đã thoát */ } }, CLOSE_GRACE_MS);
  timer.unref?.();
  p.once("exit", () => clearTimeout(timer));
}

/** Lệnh nhấn giữ thứ gì đó trong lúc chạy (chuột hoặc phím) → mã phím liên quan, từ đối số của lệnh. */
const vks = (v: string | number | undefined): number[] => String(v ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
function pressing(cmd: string, a: ReadonlyArray<string | number>): number[] | null {
  switch (cmd) {
    case "click": return vks(a[4]);
    case "drag": return vks(a[5]);
    case "wheel": return vks(a[4]);
    case "keys": case "hold": return vks(a[0]);
    case "pdown": case "pmove": return [];
    default: return null;
  }
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
/** Đối số chữ → base64 để không phụ thuộc bảng mã console/ký tự tab. */
export const textArg = b64;

export interface HelperOpts { transport: Transport; readyTimeoutMs?: number; defaultTimeoutMs?: number; setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout }

/** Đợi dòng "ready", rồi trả máy khách. Quá hạn/đóng sớm → ném HelperError (và giết tiến trình). */
export function openHelper(o: HelperOpts): Promise<HelperClient> {
  const st = o.setTimeout ?? setTimeout, ct = o.clearTimeout ?? clearTimeout;
  const dflt = o.defaultTimeoutMs ?? 8000;
  const t = o.transport;
  let alive = true;
  let seq = 0;
  /** Đang giữ QUA nhiều lệnh (kdown…kup, mbtn xuống…lên, pdown…pup): tính từ lúc GỬI lệnh nhấn tới lúc có trả lời của lệnh nhả. */
  let mouseHeld = false; const keysHeld = new Set<number>();
  let leftHeld: number[] | null = null;
  const pending = new Map<string, { cmd: string; args: ReadonlyArray<string | number>; resolve(r: HelperReply): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const exitCbs: Array<() => void> = [];
  const eventCbs: Array<(name: string) => void> = [];
  let readyResolve: (() => void) | null = null;

  const failAll = (err: HelperError) => { for (const [id, p] of pending) { ct(p.timer); p.reject(err); pending.delete(id); } };
  const heldNow = (): number[] | null => {
    const keys = new Set(keysHeld); let any = mouseHeld || keys.size > 0;
    for (const p of pending.values()) { const v = pressing(p.cmd, p.args); if (v) { any = true; for (const k of v) keys.add(k); } }
    return any ? [...keys] : null;
  };
  const sent = (cmd: string, a: ReadonlyArray<string | number>) => { if (cmd === "kdown") for (const k of vks(a[0])) keysHeld.add(k); else if (cmd === "pdown" || (cmd === "mbtn" && Number(a[3]) === 1)) mouseHeld = true; };
  const answered = (cmd: string, a: ReadonlyArray<string | number>, r: HelperReply) => {
    if (cmd === "release") { mouseHeld = false; keysHeld.clear(); }
    else if (cmd === "kup") for (const k of vks(a[0])) keysHeld.delete(k);
    else if (cmd === "pup" || (cmd === "mbtn" && Number(a[3]) !== 1) || (cmd === "pdown" && !r.ok)) mouseHeld = false;
  };
  const die = () => { if (!alive) return; alive = false; leftHeld = heldNow(); failAll(new HelperError("helper đã thoát", "closed")); for (const cb of exitCbs) { try { cb(); } catch { /* bên nghe lỗi không được làm hỏng đóng */ } } };

  t.onLine((line) => {
    if (line === "ready") { readyResolve?.(); readyResolve = null; return; }
    const tab = line.indexOf("\t");
    if (tab < 0) return;
    const id = line.slice(0, tab);
    if (id === EVENT_ID) { if (alive) for (const cb of eventCbs) { try { cb(line.slice(tab + 1)); } catch { /* bên nghe lỗi không được làm hỏng kênh */ } } return; }
    const p = pending.get(id);
    if (!p) return; // trả lời đến muộn sau hạn chót: bỏ
    pending.delete(id); ct(p.timer);
    try { const v = JSON.parse(line.slice(tab + 1)) as unknown; if (v && typeof v === "object" && typeof (v as { ok?: unknown }).ok === "boolean") { answered(p.cmd, p.args, v as HelperReply); p.resolve(v as HelperReply); } else p.reject(new HelperError("trả lời helper sai dạng", "protocol")); }
    catch { p.reject(new HelperError("trả lời helper không phải JSON", "protocol")); }
  });
  t.onExit(die);

  const client: HelperClient = {
    get alive() { return alive; },
    get leftHeld() { return alive ? heldNow() : leftHeld; },
    get inflight() { let n = 0; for (const p of pending.values()) if (p.cmd !== "state") n++; return n; },
    call(cmd, args = [], timeoutMs = dflt) {
      if (!alive) return Promise.reject(new HelperError("helper đã đóng", "closed"));
      const id = String(++seq);
      return new Promise<HelperReply>((resolve, reject) => {
        const timer = st(() => { pending.delete(id); reject(new HelperError(`helper không trả lời lệnh ${cmd} trong ${timeoutMs} ms`, "timeout")); }, timeoutMs);
        pending.set(id, { cmd, args, resolve, reject, timer }); sent(cmd, args);
        try { t.write([id, cmd, ...args.map(String)].join("\t") + "\n"); }
        catch (e) { pending.delete(id); ct(timer); reject(new HelperError(`ghi helper lỗi: ${(e as Error).message}`, "closed")); }
      });
    },
    halt() { if (!alive) return; try { t.write(`${HALT_LINE}\n`); } catch { /* đã đóng: helper tự nhả khi hết đường vào */ } },
    onEvent(cb) { eventCbs.push(cb); },
    close() { if (!alive) return; alive = false; failAll(new HelperError("helper đã đóng", "closed")); try { t.kill(); } catch { /* đã thoát */ } },
    onExit(cb) { exitCbs.push(cb); },
  };

  return new Promise<HelperClient>((resolve, reject) => {
    const timer = st(() => { readyResolve = null; client.close(); reject(new HelperError("helper không khởi động kịp", "timeout")); }, o.readyTimeoutMs ?? 20_000);
    readyResolve = () => { ct(timer); resolve(client); };
    t.onExit(() => { ct(timer); if (readyResolve) { readyResolve = null; reject(new HelperError("helper thoát trước khi sẵn sàng", "closed")); } });
  });
}
