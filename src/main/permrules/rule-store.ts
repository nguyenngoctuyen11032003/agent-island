/**
 * Kho quy tắc "Luôn cho phép" (JSON nguyên tử). KHÔNG import electron; đường dẫn, đồng hồ, fs tiêm vào.
 *  - Ghi: file tạm → rename (không bao giờ để lại file nửa chừng). Lỗi ghi KHÔNG ném: bộ nhớ vẫn đúng, `lastError()` báo lỗi.
 *  - Đọc: kiểm hình dạng từng phần tử (phần tử sai bị bỏ); file hỏng → dùng `.tmp`/`.bak` nếu có (qua safe-fs), bản hỏng đổi tên `<file>.corrupt-<ms>`; không còn bản nào thì bắt đầu rỗng.
 *  - `touch` (đếm lần dùng) ghi gộp: tối đa một lần ghi / 2 giây, phần còn lại ghi ở lần thay đổi kế tiếp hoặc `flush()` (gọi khi thoát app).
 */
import { FOREVER_REMIND_DAYS, MAX_PERM_RULES, type PermRule, type RuleExpiry } from "../../core/agent-types";
import { dueForReview, isPermRule, withExpiry } from "../../core/perm-rules";
import { readJsonVia, realFs, writeAtomic, type PermFs } from "./fs";

export interface RuleStoreOptions {
  file: string;
  now: () => number;
  fs?: PermFs;
}

export interface RuleStore {
  /** Bản sao (sửa không ảnh hưởng kho). Thứ tự = thứ tự tạo. */
  list(): PermRule[];
  get(id: string): PermRule | undefined;
  /** false: sai hình dạng, trùng id, hoặc đã đủ MAX_PERM_RULES (sau khi dọn quy tắc hết hạn). */
  add(rule: PermRule): boolean;
  revoke(id: string): boolean;
  /** Đổi hạn, KHÔNG đổi phạm vi. false: không có quy tắc, hoặc hạn không áp dụng được (session mà quy tắc không có phiên). */
  setExpiry(id: string, expiry: RuleExpiry, now: number): boolean;
  /** Xác nhận đã xem lại quy tắc vĩnh viễn: đẩy `remindAt` sang kỳ sau. */
  remind(id: string): boolean;
  /** Ghi một lần tự duyệt (uses+1, lastUsedAt). */
  touch(id: string): void;
  /** Phiên kết thúc: xóa quy tắc "session" của phiên đó. Trả về số quy tắc đã xóa. */
  endSession(sessionId: string): number;
  /** Xóa quy tắc đã hết hạn theo giờ (1h/1d). Trả về số quy tắc đã xóa. */
  prune(now: number): number;
  dueForReview(now: number): PermRule[];
  /** Ghi ngay mọi thay đổi còn treo (gọi khi thoát app). */
  flush(): void;
  /** Lỗi ghi/đọc gần nhất (null nếu lần ghi gần nhất thành công). */
  lastError(): string | null;
}

const TOUCH_FLUSH_MS = 2000;
const clone = (r: PermRule): PermRule => ({ ...r, scope: { ...r.scope } });

export function createRuleStore(opts: RuleStoreOptions): RuleStore {
  const fs = opts.fs ?? realFs;
  const { file, now } = opts;
  let rules: PermRule[] = [];
  let err: string | null = null;
  let dirty = false;
  let lastWrite = 0;

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

  function load(): void {
    // Đọc qua safe-fs: file chính hỏng/cụt → dùng `.tmp` hợp lệ hoặc `.bak` (phía ghi đã giữ `.bak`), cách ly bản hỏng thành `<file>.corrupt-<ms>`,
    // sửa lại file chính và báo sự cố cho trang Sức khỏe. File chính KHÔNG tồn tại = chưa có quy tắc nào (không hồi sinh từ `.bak`).
    const r = readJsonVia<unknown[]>(fs, file, {
      label: "perm-rules",
      shape: (v) => (Array.isArray(v) ? v : v && typeof v === "object" && Array.isArray((v as { rules?: unknown }).rules) ? (v as { rules: unknown[] }).rules : undefined),
      quarantine: (f, t) => `${f}.corrupt-${t}`,
      now,
    });
    if (r.unreadable) err = "không đọc được file quy tắc (đang bị khóa?)";
    const list = r.value;
    if (!list) return;
    const seen = new Set<string>();
    for (const item of list) {
      if (!isPermRule(item) || seen.has(item.id)) continue;
      if (rules.length >= MAX_PERM_RULES) break;
      seen.add(item.id);
      rules.push(clone(item));
    }
  }

  function persist(): void {
    try {
      writeAtomic(fs, file, JSON.stringify({ v: 1, rules }, null, 1));
      err = null;
    } catch (e) { err = msg(e); }
    dirty = false;
    lastWrite = now();
  }

  const find = (id: string) => rules.find((r) => r.id === id);
  const replace = (id: string, next: PermRule) => { rules = rules.map((r) => (r.id === id ? next : r)); };
  const timeExpired = (r: PermRule, t: number) => (r.expiry === "1h" || r.expiry === "1d") && !(typeof r.expiresAt === "number" && t < r.expiresAt);

  load();

  return {
    list: () => rules.map(clone),
    get: (id) => { const r = find(id); return r ? clone(r) : undefined; },
    add(rule) {
      if (!isPermRule(rule) || find(rule.id)) return false;
      const t = now();
      if (rules.length >= MAX_PERM_RULES) {
        const live = rules.filter((r) => !timeExpired(r, t));
        if (live.length === rules.length) return false;
        rules = live;
      }
      if (rules.length >= MAX_PERM_RULES) return false;
      rules.push(clone(rule));
      persist();
      return true;
    },
    revoke(id) {
      if (!find(id)) return false;
      rules = rules.filter((r) => r.id !== id);
      persist();
      return true;
    },
    setExpiry(id, expiry, t) {
      const r = find(id);
      if (!r) return false;
      const next = withExpiry(r, expiry, t);
      if (!next) return false;
      replace(id, next);
      persist();
      return true;
    },
    remind(id) {
      const r = find(id);
      if (!r || r.expiry !== "forever") return false;
      replace(id, { ...r, remindAt: now() + FOREVER_REMIND_DAYS * 86_400_000 });
      persist();
      return true;
    },
    touch(id) {
      const r = find(id);
      if (!r) return;
      const t = now();
      replace(id, { ...r, uses: r.uses + 1, lastUsedAt: t });
      dirty = true;
      if (t - lastWrite >= TOUCH_FLUSH_MS) persist();
    },
    endSession(sessionId) {
      const keep = rules.filter((r) => !(r.expiry === "session" && r.sessionId === sessionId));
      const n = rules.length - keep.length;
      if (n > 0) { rules = keep; persist(); }
      return n;
    },
    prune(t) {
      const keep = rules.filter((r) => !timeExpired(r, t));
      const n = rules.length - keep.length;
      if (n > 0) { rules = keep; persist(); }
      return n;
    },
    dueForReview: (t) => dueForReview(rules, t).map(clone),
    flush() { if (dirty) persist(); },
    lastError: () => err,
  };
}
