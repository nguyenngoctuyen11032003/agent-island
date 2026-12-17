/**
 * Phím chữ cho hành động chính của từng màn hình (11.5: "phím chữ cho hành động chính"). THUẦN, không DOM.
 *
 * - Mỗi màn hình (scope) đăng ký các phím của nó; scope "global" (dock/island) luôn cùng hiệu lực.
 * - PHÁT HIỆN TRÙNG: một phím chỉ thuộc một hành động trong số các scope cùng hiệu lực; đăng ký trùng bị từ chối và báo lại
 *   (kể cả trùng với phím dành riêng của điều hướng: mũi tên, Home/End, Enter, Space, Esc, Tab).
 * - Chỉ nhận phím chữ/số/dấu đơn KHÔNG kèm Ctrl/Alt/Meta (để không đụng phím tắt của hệ thống/ứng dụng); Shift được phép
 *   (phân biệt "R" với "r" bằng key). Không nhận khi người dùng đang gõ vào ô nhập.
 */
export interface KeyBinding {
  /** Mã hành động ổn định (dùng cho test/gợi ý). */
  id: string;
  /** Một ký tự: chữ, số hoặc dấu đơn. So sánh không phân biệt hoa/thường. */
  key: string;
  /** Nhãn đã dịch, hiện ở gợi ý phím. */
  label: string;
  run(): void;
  disabled?: boolean;
}

export type KeyConflictReason = "duplicate" | "reserved" | "invalid";
export interface KeyConflict { scope: string; id: string; key: string; reason: KeyConflictReason; /** Với "duplicate": hành động đã giữ phím. */ heldBy?: { scope: string; id: string } }

export const GLOBAL_SCOPE = "global";
/** Phím dành riêng cho điều hướng và hệ thống. */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(["Tab", "Enter", " ", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "Backspace", "Delete"]);

export interface KeyEventLike { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; isComposing?: boolean; repeat?: boolean }

const norm = (k: string) => k.toLowerCase();
const validKey = (k: unknown): k is string => typeof k === "string" && [...k].length === 1 && k.trim() !== "";

export interface KeyRegistry {
  /** Đăng ký (thay thế) toàn bộ phím của một scope do `owner` giữ. Trả về các phím được nhận và các phím bị từ chối. */
  register(scope: string, owner: string, bindings: readonly KeyBinding[]): { accepted: KeyBinding[]; conflicts: KeyConflict[] };
  unregister(scope: string, owner: string): void;
  /** Phím đang hiệu lực cho các scope (đã bỏ hành động bị tắt): để vẽ gợi ý. */
  hints(scopes: readonly string[]): Array<{ scope: string; id: string; key: string; label: string }>;
  /** Tìm hành động khớp một phím bấm. `editable`: đang gõ vào ô nhập ⇒ không khớp gì. */
  match(scopes: readonly string[], e: KeyEventLike, editable?: boolean): KeyBinding | null;
  /** Kiểm tra trước (không đăng ký): vì sao một phím sẽ bị từ chối. */
  check(scopes: readonly string[], key: string): KeyConflictReason | null;
}

export function createKeyRegistry(): KeyRegistry {
  // scope → owner → bindings. Thứ tự chèn = thứ tự ưu tiên khi trùng.
  const table = new Map<string, Map<string, KeyBinding[]>>();
  const owned = (scope: string) => [...(table.get(scope)?.values() ?? [])].flat();

  return {
    register(scope, owner, bindings) {
      const accepted: KeyBinding[] = [];
      const conflicts: KeyConflict[] = [];
      const scopes = scope === GLOBAL_SCOPE ? [GLOBAL_SCOPE] : [GLOBAL_SCOPE, scope];
      const taken = new Map<string, { scope: string; id: string }>();
      for (const sc of scopes) {
        for (const [o, list] of table.get(sc) ?? []) {
          if (sc === scope && o === owner) continue; // đang thay thế chính nó
          for (const b of list) if (!b.disabled) taken.set(norm(b.key), { scope: sc, id: b.id });
        }
      }
      for (const b of bindings) {
        if (!validKey(b.key)) { conflicts.push({ scope, id: b.id, key: String(b.key), reason: RESERVED_KEYS.has(b.key) ? "reserved" : "invalid" }); continue; }
        if (RESERVED_KEYS.has(b.key)) { conflicts.push({ scope, id: b.id, key: b.key, reason: "reserved" }); continue; }
        const held = taken.get(norm(b.key));
        if (held) { conflicts.push({ scope, id: b.id, key: b.key, reason: "duplicate", heldBy: held }); continue; }
        taken.set(norm(b.key), { scope, id: b.id });
        accepted.push(b);
      }
      let m = table.get(scope);
      if (!m) { m = new Map(); table.set(scope, m); }
      m.set(owner, accepted);
      return { accepted, conflicts };
    },
    unregister(scope, owner) {
      const m = table.get(scope);
      if (!m) return;
      m.delete(owner);
      if (m.size === 0) table.delete(scope);
    },
    hints(scopes) {
      const out: Array<{ scope: string; id: string; key: string; label: string }> = [];
      for (const sc of scopes) for (const b of owned(sc)) if (!b.disabled) out.push({ scope: sc, id: b.id, key: b.key.toUpperCase(), label: b.label });
      return out;
    },
    match(scopes, e, editable) {
      if (editable || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.repeat) return null;
      if (!validKey(e.key)) return null;
      const k = norm(e.key);
      for (const sc of scopes) for (const b of owned(sc)) if (!b.disabled && norm(b.key) === k) return b;
      return null;
    },
    check(scopes, key) {
      if (RESERVED_KEYS.has(key)) return "reserved";
      if (!validKey(key)) return "invalid";
      const k = norm(key);
      for (const sc of scopes) for (const b of owned(sc)) if (!b.disabled && norm(b.key) === k) return "duplicate";
      return null;
    },
  };
}

/** Phần tử mà phím chữ phải để yên (đang gõ chữ / điều khiển có phím riêng). */
export function isEditableTarget(t: { tagName?: string; isContentEditable?: boolean; getAttribute?(n: string): string | null } | null | undefined): boolean {
  if (!t) return false;
  const tag = (t.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (t.isContentEditable) return true;
  const role = t.getAttribute?.("role");
  return role === "textbox" || role === "combobox" || role === "slider" || role === "spinbutton";
}
