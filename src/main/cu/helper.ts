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
  close(): void;
  onExit(cb: () => void): void;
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
  const pending = new Map<string, { cmd: string; resolve(r: HelperReply): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const exitCbs: Array<() => void> = [];
  let readyResolve: (() => void) | null = null;

  const failAll = (err: HelperError) => { for (const [id, p] of pending) { ct(p.timer); p.reject(err); pending.delete(id); } };
  const die = () => { if (!alive) return; alive = false; failAll(new HelperError("helper đã thoát", "closed")); for (const cb of exitCbs) { try { cb(); } catch { /* bên nghe lỗi không được làm hỏng đóng */ } } };

  t.onLine((line) => {
    if (line === "ready") { readyResolve?.(); readyResolve = null; return; }
    const tab = line.indexOf("\t");
    if (tab < 0) return;
    const id = line.slice(0, tab);
    const p = pending.get(id);
    if (!p) return; // trả lời đến muộn sau hạn chót: bỏ
    pending.delete(id); ct(p.timer);
    try { const v = JSON.parse(line.slice(tab + 1)) as unknown; if (v && typeof v === "object" && typeof (v as { ok?: unknown }).ok === "boolean") p.resolve(v as HelperReply); else p.reject(new HelperError("trả lời helper sai dạng", "protocol")); }
    catch { p.reject(new HelperError("trả lời helper không phải JSON", "protocol")); }
  });
  t.onExit(die);

  const client: HelperClient = {
    get alive() { return alive; },
    get inflight() { let n = 0; for (const p of pending.values()) if (p.cmd !== "state") n++; return n; },
    call(cmd, args = [], timeoutMs = dflt) {
      if (!alive) return Promise.reject(new HelperError("helper đã đóng", "closed"));
      const id = String(++seq);
      return new Promise<HelperReply>((resolve, reject) => {
        const timer = st(() => { pending.delete(id); reject(new HelperError(`helper không trả lời lệnh ${cmd} trong ${timeoutMs} ms`, "timeout")); }, timeoutMs);
        pending.set(id, { cmd, resolve, reject, timer });
        try { t.write([id, cmd, ...args.map(String)].join("\t") + "\n"); }
        catch (e) { pending.delete(id); ct(timer); reject(new HelperError(`ghi helper lỗi: ${(e as Error).message}`, "closed")); }
      });
    },
    close() { if (!alive) return; alive = false; failAll(new HelperError("helper đã đóng", "closed")); try { t.kill(); } catch { /* đã thoát */ } },
    onExit(cb) { exitCbs.push(cb); },
  };

  return new Promise<HelperClient>((resolve, reject) => {
    const timer = st(() => { readyResolve = null; client.close(); reject(new HelperError("helper không khởi động kịp", "timeout")); }, o.readyTimeoutMs ?? 20_000);
    readyResolve = () => { ct(timer); resolve(client); };
    t.onExit(() => { ct(timer); if (readyResolve) { readyResolve = null; reject(new HelperError("helper thoát trước khi sẵn sàng", "closed")); } });
  });
}
