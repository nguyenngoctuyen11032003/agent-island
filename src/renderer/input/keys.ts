import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { dockNavInit, dockNavKey, dockNavSync, tabIndexOf, type DockItem, type DockNavOptions } from "./dock-nav";
import { createKeyRegistry, GLOBAL_SCOPE, isEditableTarget, type KeyBinding, type KeyConflict } from "./key-registry";

/* ------------------------------------------------------------------ Sổ phím dùng chung của cửa sổ island */

const registry = createKeyRegistry();
const scopes = new Set<string>([GLOBAL_SCOPE]);
const listeners = new Set<() => void>();
let version = 0;
const bump = () => { version++; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let installed = 0;
function onKeyDown(e: globalThis.KeyboardEvent) {
  if (e.defaultPrevented) return; // dock/ô nhập đã xử lý
  const hit = registry.match([...scopes], e, isEditableTarget(e.target as HTMLElement | null));
  if (!hit) return;
  e.preventDefault();
  hit.run();
}
function install() { if (installed++ === 0) window.addEventListener("keydown", onKeyDown); }
function uninstall() { if (--installed === 0) window.removeEventListener("keydown", onKeyDown); }

/** Phím đang hiệu lực (cho gợi ý), tự cập nhật khi màn hình đổi. */
export function useActiveKeyHints(): Array<{ scope: string; id: string; key: string; label: string }> {
  const v = useSyncExternalStore(subscribe, () => version);
  return useMemo(() => registry.hints([...scopes]), [v]);
}

/**
 * Đăng ký phím chữ cho hành động chính của MỘT màn hình (11.5). Gọi trong component của màn hình đó: tự gỡ khi màn hình đóng.
 * Trả về các phím bị từ chối (trùng phím khác/phím dành riêng) để màn hình tự báo lỗi nếu cần; phím bị từ chối KHÔNG hoạt động.
 * Phím chỉ có tác dụng khi island đang nhận bàn phím (chế độ tập trung, hoặc ô nhập đã xin bàn phím) và không đang gõ chữ.
 */
export function useScreenKeys(scope: string, bindings: readonly KeyBinding[], enabled = true): KeyConflict[] {
  const owner = useId();
  const latest = useRef(bindings);
  latest.current = bindings;
  const [conflicts, setConflicts] = useState<KeyConflict[]>([]);
  // Chữ ký ổn định: đăng ký lại chỉ khi tập phím/nhãn/tắt-mở đổi, không phải mỗi lần render.
  const sig = bindings.map((b) => `${b.id}|${b.key}|${b.label}|${b.disabled ? 1 : 0}`).join("\n");
  useEffect(() => {
    if (!enabled) return;
    install();
    // Gọi qua `latest` để hành động luôn là bản mới nhất mà không phải đăng ký lại.
    const wrapped = latest.current.map((b, i) => ({ ...b, run: () => latest.current[i]?.run() }));
    const r = registry.register(scope, owner, wrapped);
    scopes.add(scope);
    setConflicts(r.conflicts);
    bump();
    return () => { registry.unregister(scope, owner); if (!registryHasScope(scope)) scopes.delete(scope); uninstall(); bump(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, owner, enabled, sig]);
  return conflicts;
}
const registryHasScope = (scope: string) => registry.hints([scope]).length > 0;

/* ------------------------------------------------------------------ Dock: roving tabindex */

export interface UseDockNavOptions extends DockNavOptions {
  /** Enter / Space trên một nút. */
  onActivate(id: string): void;
  /** Esc trên dock: thu island / trả bàn phím. */
  onEscape?(): void;
  /** Vai trò của vùng chứa; mặc định "toolbar" (WAI-ARIA). Dùng "tablist" nếu mỗi nút là một tab. */
  role?: "toolbar" | "tablist";
}

/**
 * Điều hướng dock bằng bàn phím (mô hình thuần: ./dock-nav.ts). Dùng:
 *   const nav = useDockNav(items, currentId, { onActivate, onEscape });
 *   <nav {...nav.containerProps}>{items.map(i => <button key={i.id} {...nav.itemProps(i.id)} …/>)}</nav>
 * Mỗi nút trên dock giữ `onClick` riêng của mình; hook chỉ thêm tabIndex, ref, onFocus và phím mũi tên/Home/End/Enter/Space/Esc.
 */
export function useDockNav(items: readonly DockItem[], selectedId: string | undefined, o: UseDockNavOptions) {
  const [state, setState] = useState(() => dockNavInit(items, selectedId));
  const els = useRef(new Map<string, HTMLElement>());
  const opts = useRef(o);
  opts.current = o;
  const itemsKey = items.map((i) => `${i.id}${i.disabled ? "!" : ""}`).join(",");
  useEffect(() => { setState((s) => dockNavSync(s, items, selectedId)); }, [itemsKey, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    // Phím gõ vào ô nhập đặt trong dock (nếu có) không phải của dock.
    if (isEditableTarget(e.target as HTMLElement)) return;
    const cur = opts.current;
    const r = dockNavKey(state, items, e.key, { ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey }, { rtl: cur.rtl, wrap: cur.wrap, vertical: cur.vertical });
    if (!r.handled) return;
    e.preventDefault();
    e.stopPropagation();
    setState(r.state);
    if (r.focus) els.current.get(r.focus)?.focus();
    if (r.activate) cur.onActivate(r.activate);
    if (r.escape) cur.onEscape?.();
  }, [state, items]);

  return {
    active: state.active,
    containerProps: { role: o.role ?? "toolbar", "aria-orientation": o.vertical ? ("vertical" as const) : ("horizontal" as const), onKeyDown },
    itemProps: (id: string) => ({
      tabIndex: tabIndexOf(state, id),
      "data-dock-id": id,
      ref: (el: HTMLElement | null) => { if (el) els.current.set(id, el); else els.current.delete(id); },
      onFocus: () => setState((s) => (s.active === id ? s : { active: id })),
    }),
  };
}
