import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ModelInfo, ProviderStatus } from "../../core/provider-types";
import { mergeCustom } from "./models";
import { loadPrefs, onPrefsChange, savePrefs, type AssistantPrefs } from "./prefs";
import { getModels, getProviders } from "./transport";

/** Thay "{x}" trong chuỗi i18n. */
export const fmt = (s: string, v: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));

export function usePrefs(): [AssistantPrefs, (f: (p: AssistantPrefs) => AssistantPrefs) => void] {
  const [p, setP] = useState(loadPrefs);
  useEffect(() => onPrefsChange(setP), []);
  const update = useCallback((f: (p: AssistantPrefs) => AssistantPrefs) => setP((cur) => { const next = f(cur); savePrefs(next); return next; }), []);
  return [p, update];
}

export interface ProvidersState {
  /** null = kênh chat:providers chưa có (Agent A chưa xong) hoặc lỗi. */
  providers: ProviderStatus[] | null;
  models: ModelInfo[];
  /** Danh sách model gốc từ main có khả dụng không. */
  modelsAvailable: boolean;
  checking: boolean;
  recheck(): void;
}

/** Trạng thái nhà cung cấp + model; "Kiểm tra lại" gọi lại cả hai. Model tự thêm được gộp vào. */
export function useProviders(prefs: AssistantPrefs): ProvidersState {
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [base, setBase] = useState<ModelInfo[] | null>(null);
  const [checking, setChecking] = useState(true);
  const seq = useRef(0);
  const recheck = useCallback(() => {
    const id = ++seq.current;
    setChecking(true);
    void Promise.all([getProviders(), getModels()]).then(([p, m]) => {
      if (id !== seq.current) return; // kết quả cũ về muộn
      setProviders(p); setBase(m); setChecking(false);
    });
  }, []);
  useEffect(() => { recheck(); return () => { seq.current++; }; }, [recheck]);
  const models = useMemo(() => mergeCustom(base ?? [], prefs.custom), [base, prefs.custom]);
  return { providers, models, modelsAvailable: base !== null, checking, recheck };
}

export function useOnline(): boolean {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return on;
}

/** Trần chờ khung hình: cửa sổ đang ẩn (island nhường chỗ khi trợ lý thao tác máy) thì Chromium không gọi requestAnimationFrame. */
export const FRAME_BACKUP_MS = 100;
/**
 * Gom nhiều sự kiện stream thành một lần cập nhật mỗi khung hình (giữ 60 fps khi token về dồn dập). Có hẹn giờ dự phòng: chỉ dựa vào khung hình thì
 * lúc cửa sổ ẩn sự kiện nằm mãi trong hàng đợi, Live không đọc câu trả lời và không nghe tiếp.
 */
export function createFrameBatch<A>(out: (acts: A[]) => void, hidden: () => boolean = () => document.hidden): { push(a: A): void; dispose(): void } {
  let q: A[] = [], raf = 0, armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { cancelAnimationFrame(raf); clearTimeout(timer); armed = false; };
  const flush = () => { stop(); const acts = q; q = []; if (acts.length) out(acts); };
  return {
    push(a) {
      q.push(a);
      if (armed) return;
      armed = true;
      raf = requestAnimationFrame(flush);
      timer = setTimeout(flush, hidden() ? 16 : FRAME_BACKUP_MS);
    },
    dispose: stop,
  };
}

export function useFrameBatch<A>(dispatch: (acts: A[]) => void): (a: A) => void {
  const d = useRef(dispatch);
  d.current = dispatch;
  const [b] = useState(() => createFrameBatch<A>((acts) => d.current(acts)));
  useEffect(() => b.dispose, [b]);
  return b.push;
}
