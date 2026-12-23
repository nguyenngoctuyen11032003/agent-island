// Kho môi trường từ xa (10.4): mỗi môi trường (WSL/SSH/container) có TOKEN RIÊNG.
// Quy tắc: token gốc (≥256 bit) chỉ trả về MỘT lần ở `create`; đĩa chỉ giữ SHA-256(muối ‖ token) + muối. `list()` không bao giờ có băm/token.
// Nhãn LUÔN lấy từ kho (không từ hook) nên một môi trường không giả mạo nhãn của môi trường khác.
// Không import electron: đường dẫn, đồng hồ, bộ sinh ngẫu nhiên, fs đều truyền vào.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { MAX_REMOTE_ENVS, type RemoteEnv, type RemoteKind } from "../../core/agent-types";
import { defaultLabel, isRemoteKind, sanitizeLabel } from "../../core/remote-env";
import { readJsonSafe, writeAtomic, type SafeFsOps } from "../safe-fs";

export interface EnvStoreFs {
  readFileSync(file: string, enc: "utf8"): string;
  writeFileSync(file: string, data: string, opts?: { mode?: number }): void;
  renameSync(from: string, to: string): void;
  mkdirSync(dir: string, opts?: { recursive?: boolean }): unknown;
  existsSync(file: string): boolean;
}

export interface EnvStoreDeps {
  file: string;
  now?: () => number;
  /** n byte ngẫu nhiên mật mã (mặc định crypto.randomBytes). Test truyền bộ sinh xác định. */
  random?: (n: number) => Buffer;
  fs?: EnvStoreFs;
  /** Giãn cách tối thiểu giữa hai lần ghi đĩa vì `touch` (mặc định 60 s). */
  touchFlushMs?: number;
}

export type EnvStoreErrorCode = "limit" | "kind" | "notfound";
export class EnvStoreError extends Error {
  constructor(readonly code: EnvStoreErrorCode, message: string) { super(message); this.name = "EnvStoreError"; }
}

export interface EnvStore {
  /** Mọi môi trường (kể cả đã thu hồi), KHÔNG có băm/token. */
  list(): RemoteEnv[];
  get(id: string): RemoteEnv | null;
  /** Tạo môi trường; `token` chỉ có ở kết quả này. Ném EnvStoreError("limit"|"kind"). */
  create(kind: RemoteKind, label?: string): { env: RemoteEnv; token: string };
  /** Đúng token và chưa thu hồi → môi trường; ngược lại null. So sánh hằng-thời-gian; envId lạ cũng tốn thời gian như thật. */
  verify(envId: unknown, token: unknown): RemoteEnv | null;
  /** Thu hồi (không xóa: giữ lại để giao diện hiện "đã thu hồi"). Trả false nếu không có/đã thu hồi. */
  revoke(id: string): boolean;
  /** Xóa hẳn một môi trường ĐÃ thu hồi. */
  remove(id: string): boolean;
  /** Ghi `lastSeenAt` (ghi đĩa thưa). */
  touch(id: string, at?: number): void;
  /** Ghi ngay mọi thay đổi đang chờ (gọi khi thoát). */
  flush(): void;
}

interface Row extends RemoteEnv { salt: string; hash: string }
interface FileShape { version: 1; envs: Row[] }

const MAX_ROWS = MAX_REMOTE_ENVS * 3; // đã thu hồi cũng giữ, nhưng không phình vô hạn
const MAX_FILE_BYTES = 1_000_000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const TOKEN_PREFIX = "aie_";

const sha = (salt: string, token: string): Buffer => createHash("sha256").update(salt, "utf8").update("\0").update(token, "utf8").digest();
const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const DUMMY_SALT = "0".repeat(32);
const DUMMY_HASH = sha(DUMMY_SALT, "dummy");

const pub = (r: Row): RemoteEnv => {
  const e: RemoteEnv = { id: r.id, kind: r.kind, label: r.label, createdAt: r.createdAt };
  if (r.lastSeenAt !== undefined) e.lastSeenAt = r.lastSeenAt;
  if (r.revoked) e.revoked = true;
  return e;
};

function sanitizeRow(v: unknown): Row | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID_RE.test(o.id) || !isRemoteKind(o.kind)) return null;
  if (typeof o.salt !== "string" || !/^[0-9a-f]{32}$/.test(o.salt) || typeof o.hash !== "string" || !/^[0-9a-f]{64}$/.test(o.hash)) return null;
  const createdAt = typeof o.createdAt === "number" && Number.isFinite(o.createdAt) ? o.createdAt : 0;
  const r: Row = { id: o.id, kind: o.kind, label: sanitizeLabel(o.label) || defaultLabel(o.kind), createdAt, salt: o.salt, hash: o.hash };
  if (typeof o.lastSeenAt === "number" && Number.isFinite(o.lastSeenAt)) r.lastSeenAt = o.lastSeenAt;
  if (o.revoked === true) r.revoked = true;
  return r;
}

export function createEnvStore(deps: EnvStoreDeps): EnvStore {
  const fs: { fs?: SafeFsOps } = deps.fs ? { fs: Object.assign(Object.create(deps.fs) as EnvStoreFs, { unlinkSync: () => undefined }) as SafeFsOps } : {};
  const now = deps.now ?? Date.now;
  const random = deps.random ?? randomBytes;
  const touchFlushMs = deps.touchFlushMs ?? 60_000;
  let rows: Row[] = [];
  let dirty = false;
  let lastWrite = 0;
  /** Tệp có nhưng đang bị khóa: chưa biết môi trường nào hợp lệ. Từ chối mọi token, đọc lại ở lần dùng sau, không ghi đè. */
  let locked = false;

  function load(readRetries?: number) {
    const seen = new Set<string>();
    const r = readJsonSafe<Row[]>(deps.file, {
      ...fs, now, label: "remote-envs", maxBytes: MAX_FILE_BYTES, quarantine: (f, t) => `${f}.corrupt-${t}`, ...(readRetries === undefined ? {} : { readRetries }),
      shape: (v) => {
        const envs = (v as Partial<FileShape> | null)?.envs;
        return Array.isArray(envs) ? envs.slice(0, MAX_ROWS).map(sanitizeRow).filter((x): x is Row => !!x && !seen.has(x.id) && !!seen.add(x.id)) : undefined;
      },
    });
    locked = r.unreadable;
    rows = r.value ?? [];
  }
  const ensure = (): boolean => { if (locked) load(0); return !locked; };

  function write() {
    if (!ensure()) throw new Error("tệp môi trường từ xa đang bị khóa");
    const data: FileShape = { version: 1, envs: rows };
    dirty = true; // còn đúng cho tới khi ghi xong: hỏng thì lần sau ghi bù
    writeAtomic(deps.file, JSON.stringify(data, null, 1), { ...fs, now, mode: 0o600, backup: false }); // không .bak: môi trường đã thu hồi không được sống lại
    dirty = false;
    lastWrite = now();
  }

  load();

  const active = () => rows.filter((r) => !r.revoked).length;
  const newId = (): string => {
    for (let i = 0; i < 8; i++) { const id = `e${random(8).toString("hex")}`; if (!rows.some((r) => r.id === id)) return id; }
    throw new Error("không sinh được id");
  };

  return {
    list: () => { ensure(); return rows.map(pub); },
    get: (id) => { ensure(); const r = rows.find((x) => x.id === id); return r ? pub(r) : null; },
    create(kind, label) {
      if (!isRemoteKind(kind)) throw new EnvStoreError("kind", "loại môi trường không hợp lệ");
      if (!ensure()) throw new Error("tệp môi trường từ xa đang bị khóa");
      if (active() >= MAX_REMOTE_ENVS) throw new EnvStoreError("limit", `tối đa ${MAX_REMOTE_ENVS} môi trường`);
      // Hết chỗ vì nhiều bản đã thu hồi: bỏ các bản thu hồi cũ nhất.
      while (rows.length >= MAX_ROWS) {
        const i = rows.findIndex((r) => r.revoked);
        if (i < 0) throw new EnvStoreError("limit", "kho đầy");
        rows.splice(i, 1);
      }
      const token = TOKEN_PREFIX + b64url(random(32)); // 256 bit
      const salt = random(16).toString("hex");
      const row: Row = { id: newId(), kind, label: sanitizeLabel(label) || defaultLabel(kind), createdAt: now(), salt, hash: sha(salt, token).toString("hex") };
      rows.push(row);
      try { write(); } catch (e) { rows = rows.filter((r) => r !== row); throw e; }
      return { env: pub(row), token };
    },
    verify(envId, token) {
      ensure();
      const row = typeof envId === "string" ? rows.find((r) => r.id === envId) : undefined;
      const tok = typeof token === "string" && token.length <= 512 ? token : "";
      const want = row ? Buffer.from(row.hash, "hex") : DUMMY_HASH;
      const got = sha(row ? row.salt : DUMMY_SALT, tok);
      const ok = timingSafeEqual(got, want);
      return row && ok && !row.revoked ? pub(row) : null;
    },
    revoke(id) {
      const r = rows.find((x) => x.id === id);
      if (!r || (r.revoked && !dirty)) return false; // đã thu hồi nhưng lần trước chưa ghi được đĩa: ghi lại
      r.revoked = true;
      write();
      return true;
    },
    remove(id) {
      const i = rows.findIndex((x) => x.id === id && x.revoked);
      if (i < 0) return false;
      const [gone] = rows.splice(i, 1);
      try { write(); } catch (e) { rows.splice(i, 0, gone!); throw e; }
      return true;
    },
    touch(id, at) {
      const r = rows.find((x) => x.id === id);
      if (!r || r.revoked) return;
      const t = at ?? now();
      if (r.lastSeenAt !== undefined && t <= r.lastSeenAt) return;
      r.lastSeenAt = t;
      dirty = true;
      if (t - lastWrite >= touchFlushMs) { try { write(); } catch { /* ghi thưa: lần sau thử lại */ } }
    },
    flush() { if (dirty) { try { write(); } catch { /* bỏ qua */ } } },
  };
}
