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

/** Gom nhiều sự kiện stream thành một lần cập nhật mỗi khung hình (giữ 60 fps khi token về dồn dập). */
export function useFrameBatch<A>(dispatch: (acts: A[]) => void): (a: A) => void {
  const q = useRef<A[]>([]);
  const raf = useRef(0);
  const d = useRef(dispatch);
  d.current = dispatch;
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return useCallback((a: A) => {
    q.current.push(a);
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => { raf.current = 0; const acts = q.current; q.current = []; if (acts.length) d.current(acts); });
  }, []);
}
