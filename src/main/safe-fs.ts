/**
 * Ghi/đọc file cấu hình và dữ liệu AN TOÀN (M11, Prompt 15.4). KHÔNG import electron: dùng được trong test thuần Node.
 *
 * GHI (`writeAtomic`/`writeJsonAtomic`): ghi file tạm cùng thư mục (`<file>.tmp`) → fsync → (xoay bản sao lưu `<file>.bak` từ file chính
 * ĐANG HỢP LỆ) → đổi tên đè lên file chính. Chết giữa chừng ở bất kỳ bước nào: file chính vẫn là bản cũ nguyên vẹn (hoặc bản mới nguyên vẹn),
 * không bao giờ nửa nọ nửa kia. Đổi tên gặp EPERM/EBUSY/EACCES (diệt virus/trình lập chỉ mục giữ file) → thử lại vài lần có chờ. Lỗi cuối cùng được
 * ném (người gọi quyết định), file tạm được dọn. Giữ quyền của file cũ (POSIX) và đi theo liên kết tượng trưng tới đích thật.
 *
 * ĐỌC (`readJsonSafe`): file chính → (nếu hỏng) file tạm hợp lệ → `.bak` hợp lệ. Tự sửa: chép bản hỏng sang `.corrupt…` (để người dùng cứu), ghi lại
 * bản khôi phục thành file chính, và BÁO qua callback + bộ nghe toàn cục (`onRecovery`) — "đã khôi phục từ bản sao lưu" hoặc "mất, bắt đầu trống".
 * File chính KHÔNG tồn tại = cài mới/đặt lại: không sống lại từ .bak. File bị khóa lúc đọc (không phải hỏng) KHÔNG bị cách ly hay ghi đè.
 * Định dạng dữ liệu lưu không đổi: chỉ thêm file `.bak` (và `.corrupt…` khi có sự cố) cạnh file chính.
 *
 * MÃ HÓA NGHỈ (tùy chọn, `codec`): kho dữ liệu người dùng (phiên, hội thoại) truyền `FileCodec` để ghi `AIENC1:<base64>` thay vì JSON chữ thường.
 * ĐỌC luôn nhận cả hai dạng (tệp cũ chữ thường đọc được; kết quả đặt `reencode` để kho ghi lại dạng mã hóa ngay). Tệp có tiền tố mã hóa mà giải mã
 * hỏng = `undecryptable`: KHÔNG bị ghi đè hay xóa — chép/đổi tên thành `<file>.unreadable-<ts>`, dùng `.bak` nếu giải mã được, không thì bắt đầu trống.
 */
import * as nodeFs from "node:fs";
import { basename, dirname } from "node:path";
import { decideSource, parseJsonText, type Attempt, type ParseFailKind, type SourceName } from "../core/safe-json";

// ---- tầng fs có thể thay (test chèn lỗi) ---------------------------------------------------------------------------------

export interface SafeFsOps {
  readFileSync(path: string, enc: "utf8"): string;
  writeFileSync(path: string, data: string | Buffer, opts?: { mode?: number }): void;
  renameSync(from: string, to: string): void;
  unlinkSync(path: string): void;
  existsSync(path: string): boolean;
  mkdirSync(path: string, opts: { recursive: true }): unknown;
  copyFileSync?(from: string, to: string): void;
  statSync?(path: string): { size: number; mode?: number };
  realpathSync?(path: string): string;
}

/** Ghi và ép xuống đĩa (fsync) trước khi đóng: đổi tên xong mà dữ liệu chưa xuống đĩa thì mất điện vẫn ra file rỗng. */
export function durableWriteFileSync(path: string, data: string | Buffer, opts: { mode?: number } = {}): void {
  const fd = nodeFs.openSync(path, "w", opts.mode ?? 0o666);
  try {
    nodeFs.writeFileSync(fd, data);
    try { nodeFs.fsyncSync(fd); } catch { /* một số hệ tệp không hỗ trợ fsync: bỏ qua, đổi tên vẫn nguyên tử */ }
  } finally { nodeFs.closeSync(fd); }
}

/** Mã hóa nghỉ cho tệp văn bản (hiện thực: `secure/vault.ts`). Đồng bộ: khóa dữ liệu đã được mở sẵn lúc khởi động. */
export interface FileCodec {
  /** Có đang mã hóa khi ghi không (false: DPAPI không khả dụng → ghi chữ thường như cũ). */
  active(): boolean;
  /** `raw` có tiền tố mã hóa không. */
  isEncoded(raw: string): boolean;
  /** Mã hóa văn bản (không đổi nếu `!active()`). */
  encode(text: string): string;
  /** Giải mã; ném lỗi nếu hỏng/sai khóa/không khả dụng. */
  decode(raw: string): string;
}

export const nodeOps: SafeFsOps = {
  readFileSync: (p, enc) => nodeFs.readFileSync(p, enc),
  writeFileSync: (p, d, o) => durableWriteFileSync(p, d, o),
  renameSync: (a, b) => nodeFs.renameSync(a, b),
  unlinkSync: (p) => nodeFs.unlinkSync(p),
  existsSync: (p) => nodeFs.existsSync(p),
  mkdirSync: (p, o) => nodeFs.mkdirSync(p, o),
  copyFileSync: (a, b) => nodeFs.copyFileSync(a, b),
  statSync: (p) => nodeFs.statSync(p),
  realpathSync: (p) => nodeFs.realpathSync(p),
};

const errCode = (e: unknown): string => String((e as NodeJS.ErrnoException | undefined)?.code ?? "");
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** Chờ đồng bộ (chỉ dùng cho thử lại ngắn khi đổi tên bị khóa). */
export function sleepSync(ms: number): void {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* môi trường không cho: bỏ qua */ }
}

const TRANSIENT = new Set(["EPERM", "EBUSY", "EACCES", "EAGAIN"]);

// ---- bộ nghe sự cố khôi phục -----------------------------------------------------------------------------------------------

export interface RecoveryEvent {
  at: number;
  /** Đường dẫn file (để hiển thị cho kỹ thuật viên; KHÔNG kèm nội dung). */
  file: string;
  /** Tên dữ liệu thân thiện ("Cài đặt", "Việc cần làm"…). */
  label: string;
  kind: "restored" | "lost";
  from?: "tmp" | "bak";
  problem: ParseFailKind;
  quarantinedTo?: string;
}

const MAX_EVENTS = 20;
let events: RecoveryEvent[] = [];
const listeners = new Set<(e: RecoveryEvent) => void>();

/** Đăng ký nghe; các sự cố đã xảy ra TRƯỚC khi đăng ký (store nạp lúc khởi động) được phát lại ngay. Trả hàm hủy. */
export function onRecovery(fn: (e: RecoveryEvent) => void): () => void {
  listeners.add(fn);
  for (const e of events) { try { fn(e); } catch { /* người nghe lỗi không ảnh hưởng */ } }
  return () => { listeners.delete(fn); };
}
export const recentRecoveries = (): RecoveryEvent[] => events.slice();
export function resetRecoveries(): void { events = []; listeners.clear(); lastBackup.clear(); blocked.clear(); }
export function emitRecovery(e: RecoveryEvent): void {
  events = [...events, e].slice(-MAX_EVENTS);
  for (const l of [...listeners]) { try { l(e); } catch { /* idem */ } }
}

// ---- ghi -------------------------------------------------------------------------------------------------------------------

export interface WriteOptions {
  mode?: number;
  /** Xoay `<file>.bak` từ file chính hợp lệ trước khi đè. Mặc định bật. `minIntervalMs`: tối đa một lần xoay trong khoảng này (file ghi dày). */
  backup?: boolean | { minIntervalMs?: number };
  /**
   * File chính hiện tại phải thế nào mới được chép thành .bak: "json" (mặc định, parse được), "nonempty" (nhị phân), hoặc hàm tự kiểm
   * (nhận đường dẫn file chính; ví dụ giải mã thử dữ liệu đã mã hóa). Không đạt → giữ nguyên .bak cũ.
   */
  existingCheck?: "json" | "nonempty" | ((file: string) => boolean);
  fs?: SafeFsOps;
  now?: () => number;
  /** Số lần thử lại khi đổi tên gặp EPERM/EBUSY (mặc định 4, chờ 15·2^n ms). */
  retries?: number;
  sleep?: (ms: number) => void;
  /** Đường dẫn file tạm (mặc định `<file>.tmp`). */
  tmpPath?: string;
  /** Mã hóa nghỉ cho `writeJsonAtomic` và cho kiểm tra .bak mặc định. */
  codec?: FileCodec;
}

const lastBackup = new Map<string, number>();

/** Tệp chính tồn tại nhưng lần đọc gần nhất bị khóa (diệt virus, đồng bộ đám mây): kho đang chạy bằng dữ liệu KHÔNG đầy đủ. `value` = đã lấy từ bản sao. */
const blocked = new Map<string, { label: string; value: boolean }>();

/** Sắp ghi đè một tệp chưa từng đọc được: chép bản cũ sang `<file>.unreadable-<ts>` trước. Không chép được (còn khóa) → ném, người gọi thử lại sau. */
function keepBlocked(ops: SafeFsOps, target: string, now: number): void {
  const b = blocked.get(target);
  if (!b) return;
  if (ops.existsSync(target)) {
    const to = `${target}.unreadable-${now}`;
    if (ops.copyFileSync) ops.copyFileSync(target, to); else ops.writeFileSync(to, ops.readFileSync(target, "utf8"));
    if (!b.value) emitRecovery({ at: now, file: target, label: b.label, kind: "lost", problem: "unreadable", quarantinedTo: to });
  }
  blocked.delete(target);
}

/** Đi theo liên kết tượng trưng: ghi/đọc tại đích thật (file tạm phải cùng ổ với đích để đổi tên nguyên tử). */
function resolveLink(ops: SafeFsOps, file: string): string {
  if (!ops.realpathSync) return file;
  try { if (ops.existsSync(file)) return ops.realpathSync(file); } catch { /* dùng nguyên đường dẫn */ }
  return file;
}

function rotateBackup(ops: SafeFsOps, target: string, o: WriteOptions, now: number): void {
  if (o.backup === false) return;
  const interval = typeof o.backup === "object" ? o.backup.minIntervalMs ?? 0 : 0;
  const last = lastBackup.get(target);
  if (interval > 0 && last !== undefined && now - last < interval) return;
  try {
    if (!ops.existsSync(target)) return;
    const bak = `${target}.bak`, bakTmp = `${bak}.tmp`;
    // Chỉ xoay khi file chính đang hợp lệ: không bao giờ để bản hỏng đè mất bản sao lưu tốt.
    let text: string | undefined;
    if (typeof o.existingCheck === "function") { if (!o.existingCheck(target)) return; }
    else if (o.existingCheck === "nonempty") { if (!ops.statSync || ops.statSync(target).size <= 0) return; }
    else {
      text = ops.readFileSync(target, "utf8");
      // Tệp chính đã mã hóa: chỉ xoay khi giải mã được và JSON hợp lệ; .bak giữ nguyên dạng mã hóa (chép thô, không bao giờ ghi bản rõ).
      let plain = text;
      if (o.codec?.isEncoded(text)) { try { plain = o.codec.decode(text); } catch { return; } }
      if (!parseJsonText(plain).ok) return;
    }
    if (ops.copyFileSync) ops.copyFileSync(target, bakTmp);
    else if (text !== undefined) ops.writeFileSync(bakTmp, text);
    else return;
    ops.renameSync(bakTmp, bak);
    lastBackup.set(target, now);
  } catch {
    // sao lưu là tùy chọn: lỗi sao lưu không được chặn việc lưu dữ liệu; chỉ dọn file tạm của bản sao lưu.
    try { ops.unlinkSync(`${target}.bak.tmp`); } catch { /* không có */ }
  }
}

export class SafeWriteError extends Error {
  constructor(readonly file: string, readonly phase: "mkdir" | "write" | "rename", readonly code: string, message: string) { super(message); this.name = "SafeWriteError"; }
}

/** Ghi nguyên tử + bản sao lưu. Ném `SafeWriteError` nếu thất bại (file chính giữ nguyên, file tạm đã dọn). */
export function writeAtomic(file: string, data: string | Buffer, o: WriteOptions = {}): void {
  const ops = o.fs ?? nodeOps;
  const now = (o.now ?? Date.now)();
  const target = resolveLink(ops, file);
  const tmp = o.tmpPath ?? `${target}.tmp`;
  let mode = o.mode;
  if (mode === undefined && process.platform !== "win32" && ops.statSync) {
    try { if (ops.existsSync(target)) mode = (ops.statSync(target).mode ?? 0o600) & 0o777; } catch { /* mặc định */ }
  }
  let phase: SafeWriteError["phase"] = "mkdir";
  try {
    ops.mkdirSync(dirname(target), { recursive: true });
    phase = "write";
    keepBlocked(ops, target, now);
    ops.writeFileSync(tmp, data, mode !== undefined ? { mode } : undefined);
    rotateBackup(ops, target, o, now);
    phase = "rename";
    const retries = Math.max(0, o.retries ?? 4);
    const sleep = o.sleep ?? sleepSync;
    for (let i = 0; ; i++) {
      try { ops.renameSync(tmp, target); break; } catch (e) {
        if (i >= retries || !TRANSIENT.has(errCode(e))) throw e;
        sleep(15 * 2 ** i);
      }
    }
  } catch (e) {
    try { ops.unlinkSync(tmp); } catch { /* không có thì thôi */ }
    throw new SafeWriteError(file, phase, errCode(e), errMsg(e));
  }
}

export interface JsonWriteOptions extends WriteOptions { space?: number }
/** `JSON.stringify` rồi `writeAtomic`. Định dạng giữ như người gọi vốn dùng (truyền `space`). */
export function writeJsonAtomic(file: string, value: unknown, o: JsonWriteOptions = {}): void {
  const json = JSON.stringify(value, null, o.space);
  writeAtomic(file, o.codec ? o.codec.encode(json) : json, o);
}

// ---- đọc có tự sửa -------------------------------------------------------------------------------------------------------

export interface ReadJsonOptions<T> {
  /** Chuẩn hóa/kiểm hình dạng giá trị đã parse: trả `undefined` hoặc ném lỗi = sai hình dạng (coi như hỏng). Mặc định nhận mọi giá trị. */
  shape?: (v: unknown) => T | undefined;
  /** File lớn hơn mức này coi là hỏng (không đọc vào RAM). */
  maxBytes?: number;
  /** Tên dữ liệu thân thiện cho thông báo (mặc định tên file). */
  label?: string;
  fs?: SafeFsOps;
  now?: () => number;
  /** Mã hóa nghỉ: nhận cả tệp mã hóa lẫn tệp chữ thường cũ. */
  codec?: FileCodec;
  /** Tên file cách ly cho bản hỏng; `false` = không giữ. Mặc định `<file>.corrupt`. */
  quarantine?: false | ((file: string, now: number) => string);
  /** Ghi lại bản khôi phục thành file chính (mặc định bật). */
  repair?: boolean;
  /** Thử đọc lại khi file bị khóa (mặc định 2 lần, chờ 50 rồi 200 ms). */
  readRetries?: number;
  sleep?: (ms: number) => void;
  onRecover?: (e: RecoveryEvent) => void;
}

export interface ReadResult<T> {
  value: T | undefined;
  source: SourceName | "none";
  /** Dữ liệu đến từ tmp/bak thay vì file chính. */
  restored: boolean;
  /** Có file chính nhưng hỏng, không khôi phục được → trống. */
  lost: boolean;
  /** Không có file chính (cài mới/đặt lại). */
  fresh: boolean;
  /** File chính bị khóa/không đọc được lúc này (không phải hỏng). */
  unreadable: boolean;
  /** Có `codec` đang bật mà dữ liệu vừa đọc đến từ văn bản chữ thường (tệp cũ/.bak chữ thường): kho nên ghi lại ngay để chuyển sang dạng mã hóa. */
  reencode: boolean;
  quarantinedTo?: string;
  event?: RecoveryEvent;
}

interface Got<T> extends Attempt<T> { raw?: string; plain?: boolean }

function attempt<T>(ops: SafeFsOps, path: string, o: ReadJsonOptions<T>, retries: number, sleep: (ms: number) => void): Got<T> {
  for (let i = 0; ; i++) {
    try {
      if (!ops.existsSync(path)) return { state: "missing" };
      if (o.maxBytes !== undefined && ops.statSync && ops.statSync(path).size > o.maxBytes) return { state: "too-large" };
      const raw = ops.readFileSync(path, "utf8");
      let text = raw;
      const enc = !!o.codec?.isEncoded(raw);
      if (enc) { try { text = o.codec!.decode(raw); } catch { return { state: "undecryptable" }; } }
      const r = parseJsonText<T>(text, o.shape);
      return r.ok ? { state: "ok", value: r.value, raw, plain: !enc } : { state: r.kind };
    } catch (e) {
      if (errCode(e) === "ENOENT") return { state: "missing" };
      if (i < retries && TRANSIENT.has(errCode(e))) { sleep(50 * 4 ** i); continue; }
      return { state: "unreadable" };
    }
  }
}

/** Đọc JSON với phương án dự phòng và tự sửa. Không bao giờ ném. */
export function readJsonSafe<T = unknown>(file: string, o: ReadJsonOptions<T> = {}): ReadResult<T> {
  const ops = o.fs ?? nodeOps;
  const now = (o.now ?? Date.now)();
  const target = resolveLink(ops, file);
  const retries = o.readRetries ?? 2;
  const sleep = o.sleep ?? sleepSync;
  const main = attempt(ops, target, o, retries, sleep);
  if (main.state !== "unreadable") blocked.delete(target);
  if (main.state === "ok") return { value: main.value, source: "main", restored: false, lost: false, fresh: false, unreadable: false, reencode: !!o.codec?.active() && main.plain === true };
  const tmp = main.state === "missing" ? undefined : attempt(ops, `${target}.tmp`, o, 0, sleep);
  const bak = main.state === "missing" ? undefined : attempt(ops, `${target}.bak`, o, 0, sleep);
  const d = decideSource({ main, tmp, bak });
  const base: ReadResult<T> = { value: undefined, source: "none", restored: false, lost: false, fresh: d.fresh, unreadable: main.state === "unreadable", reencode: false };
  if (d.fresh) return base;

  const label = o.label ?? basename(file);
  if (main.state === "unreadable") blocked.set(target, { label, value: d.use !== "none" });
  let quarantinedTo: string | undefined;
  // Không giải mã được ≠ hỏng: tên riêng `.unreadable-<ts>` để người dùng nhận ra và cứu (đổi tên lại khi đăng nhập đúng tài khoản Windows).
  const qName = o.quarantine === false ? undefined : main.state === "undecryptable" ? `${target}.unreadable-${now}` : (o.quarantine ?? ((f: string) => `${f}.corrupt`))(target, now);
  const chosen = d.use === "none" ? undefined : d.use === "tmp" ? tmp : bak;

  const canRepair = !!chosen && d.repairMain && o.repair !== false && chosen.raw !== undefined;
  if (d.quarantineMain && qName) {
    try {
      if (chosen) { // còn bản khôi phục: CHÉP bản hỏng đi (file chính giữ nguyên tới khi được ghi đè an toàn)
        if (ops.copyFileSync) ops.copyFileSync(target, qName); else ops.writeFileSync(qName, ops.readFileSync(target, "utf8"));
      } else ops.renameSync(target, qName); // không còn gì để khôi phục: chuyển hẳn bản hỏng đi, lần lưu sau tạo file mới
      quarantinedTo = qName;
    } catch { /* không giữ được bản hỏng thì thôi, không chặn */ }
  }
  if (canRepair) {
    try { writeAtomic(target, chosen!.raw!, { fs: ops, now: () => now, backup: false, retries: 2, sleep }); } catch { /* không sửa được file chính: giá trị vẫn dùng được trong bộ nhớ */ }
  }
  const problem = d.problem ?? "unreadable";
  let event: RecoveryEvent | undefined;
  if (d.restored) event = { at: now, file: target, label, kind: "restored", from: d.use as "tmp" | "bak", problem, ...(quarantinedTo ? { quarantinedTo } : {}) };
  else if (d.lost) event = { at: now, file: target, label, kind: "lost", problem, ...(quarantinedTo ? { quarantinedTo } : {}) };
  if (event) { emitRecovery(event); try { o.onRecover?.(event); } catch { /* idem */ } }
  return { ...base, value: chosen?.value, source: d.use, restored: d.restored, lost: d.lost, reencode: !!o.codec?.active() && !!chosen && chosen.plain === true, ...(quarantinedTo ? { quarantinedTo } : {}), ...(event ? { event } : {}) };
}

/**
 * Sau khi di chuyển sang mã hóa nghỉ, `<file>.bak` chữ thường của bản cũ được giữ MỘT lần (phòng người dùng mất dữ liệu nếu có sự cố ngay lúc di chuyển).
 * Gọi ở lần nạp kế tiếp, khi tệp chính ĐÃ mã hóa và đọc tốt: thay `.bak` chữ thường bằng bản chép thô của tệp chính (cùng dữ liệu, dạng mã hóa).
 * Chỉ động khi tệp chính giải mã + parse được và `.bak` tồn tại mà KHÔNG phải dạng mã hóa. Không bao giờ ném. Trả true nếu đã thay.
 */
export function encryptPlainBackup(file: string, codec: FileCodec, fs: SafeFsOps = nodeOps): boolean {
  try {
    const target = resolveLink(fs, file);
    const bak = `${target}.bak`;
    if (!codec.active() || !fs.existsSync(target) || !fs.existsSync(bak) || !fs.copyFileSync) return false;
    const main = fs.readFileSync(target, "utf8");
    if (!codec.isEncoded(main) || !parseJsonText(codec.decode(main)).ok) return false;
    if (codec.isEncoded(fs.readFileSync(bak, "utf8"))) return false; // đã mã hóa: giữ nguyên (kể cả bản không giải mã được bằng khóa này)
    const tmp = `${bak}.tmp`;
    fs.copyFileSync(target, tmp);
    fs.renameSync(tmp, bak);
    return true;
  } catch { try { fs.unlinkSync(`${resolveLink(fs, file)}.bak.tmp`); } catch { /* không có */ } return false; }
}
