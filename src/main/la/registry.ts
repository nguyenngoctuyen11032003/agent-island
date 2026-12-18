/**
 * Sổ plugin: bản ghi `LaPluginRecord[]` trong tệp riêng `la-plugins.json` (đường dẫn tiêm vào).
 *  - Đĩa chỉ giữ BĂM token + 8 ký tự đầu; token thật chỉ trả MỘT LẦN lúc tạo/xoay.
 *  - Ghi nguyên tử (tmp → fsync → rename) + `la-plugins.json.bak` (safe-fs, M11), quyền 0600 khi hệ điều hành hỗ trợ; nạp tự sửa khi hỏng.
 *  - `touch(lastSeenAt)` chỉ ghi nhớ trong RAM, ghi đĩa gộp (tối đa 1 lần/phút, lúc có thao tác kế tiếp hoặc `flush()`); không timer.
 *  - Thu hồi/tắt/mất quyền → gọi `onRevoke`/`onPermissions` NGAY để dịch vụ xóa activity.
 * Không import electron.
 */
import { randomBytes } from "node:crypto";
import { isPublicHostname, slugToId } from "../../core/la-manifest";
import { cleanText, codePointLength } from "../../core/la-text";
import { generateToken, hashToken, looksLikeToken, tokenPrefix, verifyToken } from "../../core/la-token";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import { LA_PERMISSIONS, type LaError, type LaErrorCode, type LaPermission, type LaPluginRecord, type LaPluginState, type LaPluginView, type LaResult, type PluginManifest, LA_SENSITIVE_PERMISSIONS } from "../../core/m9-types";

export const LA_MAX_PLUGINS = 32;
export const LA_NAME_MAX = 48;
const TOUCH_PERSIST_MS = 60_000;

export interface RegistryOpts {
  /** Đường dẫn `la-plugins.json`. Vắng = chỉ RAM (test). */
  file?: string;
  now?: () => number;
  rand?: (n: number) => Uint8Array;
  log?: (msg: string) => void;
}
export interface RegistryHooks {
  /** Plugin bị thu hồi hoặc tắt: dọn activity + đóng WebSocket. */
  onDeactivate?(id: string, why: "revoked" | "disabled"): void;
  /** Token vừa xoay: đóng các WebSocket đang dùng token cũ (activity vẫn giữ). */
  onRotate?(id: string): void;
  /** Plugin bị rút quyền `lost` (đã lưu). */
  onPermissionsLost?(id: string, lost: LaPermission[]): void;
  /** Bất kỳ thay đổi nào ở danh sách plugin (để đẩy sự kiện `plugins`). */
  onChange?(): void;
}
export interface CreateInput {
  name: string;
  permissions: LaPermission[];
  networkHosts?: string[];
  origin?: "manual" | "manifest";
  /** id cố định (slug của manifest); vắng = suy từ `name`. */
  id?: string;
  version?: string;
  author?: string;
  description?: string;
}

export interface LaRegistry {
  setHooks(h: RegistryHooks): void;
  list(): LaPluginRecord[];
  get(id: string): LaPluginRecord | undefined;
  state(r: LaPluginRecord): LaPluginState;
  views(activeCount: (id: string) => number): LaPluginView[];
  view(id: string, activeCount: number): LaPluginView | undefined;
  create(i: CreateInput): LaResult<{ record: LaPluginRecord; token: string }>;
  /** Nhập manifest đã kiểm. `approved` = quyền NHẠY CẢM người dùng đã duyệt; quyền nhạy cảm khác không được bật. */
  importManifest(m: PluginManifest, approved: readonly LaPermission[]): LaResult<{ record: LaPluginRecord; token: string }>;
  /** Xác thực token → plugin còn hiệu lực. Mã lỗi: unauthorized (không khớp/đã thu hồi), revoked (plugin đang tắt). */
  authenticate(token: string): LaResult<LaPluginRecord>;
  rotate(id: string): LaResult<{ token: string }>;
  revoke(id: string): LaResult<null>;
  setEnabled(id: string, enabled: boolean): LaResult<LaPluginRecord>;
  setPermissions(id: string, permissions: LaPermission[]): LaResult<LaPluginRecord>;
  touch(id: string): void;
  flush(): void;
}

const fail = (code: LaErrorCode, message: string, field?: string): { ok: false; error: LaError } => ({ ok: false, error: field === undefined ? { code, message } : { code, message, field } });
const isPerm = (p: unknown): p is LaPermission => typeof p === "string" && (LA_PERMISSIONS as readonly string[]).includes(p);
const uniq = <T,>(a: T[]): T[] => [...new Set(a)];

function sanitizeRecord(x: unknown): LaPluginRecord | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Record<string, unknown>;
  const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
  const id = str(o.id, 64), name = str(o.name, 200);
  if (!id || !/^[a-z][a-z0-9-]{1,31}$/.test(id) || !name) return undefined;
  const tokenHash = typeof o.tokenHash === "string" && (o.tokenHash === "" || /^[0-9a-f]{64}$/.test(o.tokenHash)) ? o.tokenHash : undefined;
  if (tokenHash === undefined) return undefined;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  const createdAt = num(o.createdAt);
  if (createdAt === undefined) return undefined;
  const rec: LaPluginRecord = {
    id, name, tokenHash,
    tokenPrefix: str(o.tokenPrefix, 8) ?? "",
    permissions: Array.isArray(o.permissions) ? uniq(o.permissions.filter(isPerm)) : [],
    networkHosts: Array.isArray(o.networkHosts) ? o.networkHosts.filter((h): h is string => typeof h === "string" && isPublicHostname(h)).slice(0, 8) : [],
    enabled: o.enabled === true,
    origin: o.origin === "manifest" ? "manifest" : "manual",
    createdAt,
  };
  const v = str(o.version, 32), a = str(o.author, 200), d = str(o.description, 600);
  if (v) rec.version = v;
  if (a) rec.author = a;
  if (d) rec.description = d;
  const ls = num(o.lastSeenAt), rv = num(o.revokedAt);
  if (ls !== undefined) rec.lastSeenAt = ls;
  if (rv !== undefined) { rec.revokedAt = rv; rec.tokenHash = ""; rec.enabled = false; }
  return rec;
}

export function createLaRegistry(opts: RegistryOpts = {}): LaRegistry {
  const now = opts.now ?? (() => Date.now());
  const rand = opts.rand ?? ((n: number) => randomBytes(n));
  const log = opts.log ?? (() => {});
  let hooks: RegistryHooks = {};
  let records: LaPluginRecord[] = [];
  let dirty = false;
  let lastPersist = 0;

  if (opts.file) {
    const r = readJsonSafe<{ plugins: unknown[] }>(opts.file, { label: "la-plugins", shape: (v) => (v && typeof v === "object" && Array.isArray((v as { plugins?: unknown }).plugins) ? (v as { plugins: unknown[] }) : undefined) });
    if (r.lost) log("la-plugins.json hỏng và không có bản sao lưu: bắt đầu rỗng (bản hỏng giữ ở .corrupt)");
    else if (r.restored) log("la-plugins.json hỏng: đã khôi phục từ bản sao lưu");
    if (r.value) {
      const seen = new Set<string>();
      for (const x of r.value.plugins.slice(0, 256)) {
        const rec = sanitizeRecord(x);
        if (rec && !seen.has(rec.id)) { seen.add(rec.id); records.push(rec); }
      }
    }
  }

  const persist = (): void => {
    dirty = false;
    lastPersist = now();
    if (!opts.file) return;
    try { writeJsonAtomic(opts.file, { v: 1, plugins: records }, { space: 2, mode: 0o600, now, backup: { minIntervalMs: 60_000 } }); }
    catch { log("Không ghi được la-plugins.json"); }
  };
  const stateOf = (r: LaPluginRecord): LaPluginState => (r.revokedAt !== undefined ? "revoked" : r.enabled ? "active" : "disabled");
  const copy = (r: LaPluginRecord): LaPluginRecord => ({ ...r, permissions: [...r.permissions], networkHosts: [...r.networkHosts] });
  const find = (id: string): LaPluginRecord | undefined => records.find((r) => r.id === id);
  const changed = (): void => { try { hooks.onChange?.(); } catch { /* bỏ qua */ } };
  const newToken = (): string => generateToken(rand);

  const make = (i: CreateInput, perms: LaPermission[]): LaResult<{ record: LaPluginRecord; token: string }> => {
    const name = cleanText(typeof i.name === "string" ? i.name : "");
    if (name.length === 0) return fail("bad_schema", "Tên plugin không được rỗng", "name");
    if (codePointLength(name) > LA_NAME_MAX) return fail("bad_schema", "Tên plugin quá dài", "name");
    const id = i.id ?? slugToId(name);
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(id)) return fail("bad_schema", "Mã plugin không hợp lệ", "name");
    // Bản ghi đã thu hồi cùng id/tên được thay (activity của nó đã bị xóa từ lúc thu hồi).
    const clash = (r: LaPluginRecord): boolean => r.id === id || r.name.toLowerCase() === name.toLowerCase();
    const live = records.find((r) => clash(r) && r.revokedAt === undefined);
    if (live) return fail("bad_schema", "Đã có plugin trùng tên", "name");
    const kept = records.filter((r) => !clash(r));
    if (kept.length >= LA_MAX_PLUGINS) return fail("quota_exceeded", "Đã đạt số plugin tối đa", "name");
    records = kept;
    const token = newToken();
    const record: LaPluginRecord = {
      id, name,
      ...(i.version ? { version: i.version } : {}),
      ...(i.author ? { author: i.author } : {}),
      ...(i.description ? { description: i.description } : {}),
      tokenHash: hashToken(token), tokenPrefix: tokenPrefix(token),
      permissions: uniq(perms), networkHosts: uniq(i.networkHosts ?? []),
      enabled: true, origin: i.origin ?? "manual", createdAt: now(),
    };
    records.push(record);
    persist();
    changed();
    return { ok: true, value: { record: copy(record), token } };
  };

  const deactivate = (r: LaPluginRecord, why: "revoked" | "disabled"): void => {
    try { hooks.onDeactivate?.(r.id, why); } catch { /* bỏ qua */ }
  };

  return {
    setHooks(h) { hooks = h; },
    list: () => records.map(copy),
    get: (id) => { const r = find(id); return r ? copy(r) : undefined; },
    state: stateOf,
    views: (activeCount) => records.map((r) => toView(r, activeCount(r.id))),
    view: (id, n) => { const r = find(id); return r ? toView(r, n) : undefined; },
    create(i) {
      for (const p of i.permissions) if (!isPerm(p)) return fail("bad_schema", "Quyền không hợp lệ", "permissions");
      const hosts = i.networkHosts ?? [];
      if (hosts.length > 8 || hosts.some((h) => typeof h !== "string" || !isPublicHostname(h))) return fail("bad_schema", "Tên miền không hợp lệ", "networkHosts");
      return make(i, i.permissions);
    },
    importManifest(m, approved) {
      const ok = new Set(approved.filter(isPerm));
      // Quyền thường (không nhạy cảm) cấp theo manifest; quyền nhạy cảm CHỈ khi người dùng đã duyệt.
      const perms = m.permissions.filter((p) => !LA_SENSITIVE_PERMISSIONS.includes(p) || ok.has(p));
      return make({
        name: m.displayName ?? m.name, id: m.name, permissions: perms, networkHosts: m.network ?? [], origin: "manifest",
        version: m.version, author: m.author, description: m.description,
      }, perms);
    },
    authenticate(token) {
      if (typeof token !== "string" || !looksLikeToken(token)) return fail("unauthorized", "Token không hợp lệ");
      // Duyệt HẾT bản ghi (không thoát sớm) để thời gian không lộ vị trí khớp.
      let hit: LaPluginRecord | undefined;
      for (const r of records) if (r.tokenHash !== "" && verifyToken(token, r.tokenHash) && !hit) hit = r;
      if (!hit) return fail("unauthorized", "Token không hợp lệ hoặc đã bị thu hồi");
      if (hit.revokedAt !== undefined) return fail("revoked", "Plugin đã bị thu hồi");
      if (!hit.enabled) return fail("revoked", "Plugin đã bị tắt");
      return { ok: true, value: copy(hit) };
    },
    rotate(id) {
      const r = find(id);
      if (!r) return fail("not_found", "Không có plugin này");
      if (r.revokedAt !== undefined) return fail("revoked", "Plugin đã bị thu hồi, không xoay được token");
      const token = newToken();
      r.tokenHash = hashToken(token);
      r.tokenPrefix = tokenPrefix(token);
      persist();
      // Token cũ vô hiệu NGAY: đóng WebSocket đã xác thực bằng token cũ (plugin kết nối lại bằng token mới).
      try { hooks.onRotate?.(r.id); } catch { /* bỏ qua */ }
      changed();
      return { ok: true, value: { token } };
    },
    revoke(id) {
      const r = find(id);
      if (!r) return fail("not_found", "Không có plugin này");
      if (r.revokedAt === undefined) {
        r.revokedAt = now();
        r.tokenHash = "";
        r.enabled = false;
        persist();
        deactivate(r, "revoked");
        changed();
      }
      return { ok: true, value: null };
    },
    setEnabled(id, enabled) {
      const r = find(id);
      if (!r) return fail("not_found", "Không có plugin này");
      if (r.revokedAt !== undefined) return fail("revoked", "Plugin đã bị thu hồi");
      if (r.enabled !== enabled) {
        r.enabled = enabled;
        persist();
        if (!enabled) deactivate(r, "disabled");
        changed();
      }
      return { ok: true, value: copy(r) };
    },
    setPermissions(id, permissions) {
      const r = find(id);
      if (!r) return fail("not_found", "Không có plugin này");
      if (r.revokedAt !== undefined) return fail("revoked", "Plugin đã bị thu hồi");
      if (permissions.some((p) => !isPerm(p))) return fail("bad_schema", "Quyền không hợp lệ", "permissions");
      const next = uniq(permissions);
      const lost = r.permissions.filter((p) => !next.includes(p));
      r.permissions = next;
      persist();
      if (lost.length > 0) { try { hooks.onPermissionsLost?.(r.id, lost); } catch { /* bỏ qua */ } }
      changed();
      return { ok: true, value: copy(r) };
    },
    touch(id) {
      const r = find(id);
      if (!r) return;
      const t = now();
      r.lastSeenAt = t;
      dirty = true;
      if (t - lastPersist >= TOUCH_PERSIST_MS) persist();
    },
    flush() { if (dirty) persist(); },
  };
}

function toView(r: LaPluginRecord, activeCount: number): LaPluginView {
  const { tokenHash: _omit, ...rest } = r;
  void _omit;
  return { ...rest, permissions: [...r.permissions], networkHosts: [...r.networkHosts], state: r.revokedAt !== undefined ? "revoked" : r.enabled ? "active" : "disabled", activeCount };
}
