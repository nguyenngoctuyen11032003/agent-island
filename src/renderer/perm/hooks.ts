import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createPermApi, type PermApi } from "./api";
import { LogStore, RulesStore } from "./store";

type Store<S> = { subscribe(fn: () => void): () => void; getState(): S };
/** Đăng ký lắng nghe một store (an toàn khi render phía máy chủ: snapshot ban đầu). */
export function useStore<S>(store: Store<S>): S {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Tải khi mount và khi cửa sổ lấy lại focus (người dùng vừa bấm “Luôn cho phép” ở island). Không timer. `store` phải ổn định (useMemo). */
export function useReload(store: { load(): Promise<void> }): void {
  useEffect(() => {
    void store.load();
    const on = () => { void store.load(); };
    window.addEventListener("focus", on);
    return () => window.removeEventListener("focus", on);
  }, [store]);
}

export const useApi = (api?: PermApi): PermApi => useMemo(() => api ?? createPermApi(), [api]);
export const useRulesStore = (api: PermApi) => useMemo(() => new RulesStore(api), [api]);
export const useLogStore = (api: PermApi) => useMemo(() => new LogStore(api), [api]);
