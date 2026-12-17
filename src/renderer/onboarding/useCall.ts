import { useCallback, useEffect, useReducer, useRef } from "react";
import { callReducer, errorText, type CallAction, type CallState } from "./call";
import { OnbUnavailableError } from "./onbApi";

export interface UseCallOptions { fallback: string; unavailable?: string }

/**
 * Một lệnh gọi bất đồng bộ với đủ trạng thái: idle · loading · ok · error. Không chạy chồng (bấm lúc đang tải bị bỏ qua),
 * không setState sau khi gỡ component, và kết quả của lần gọi cũ không ghi đè lần gọi mới.
 */
export function useCall<A extends unknown[], T>(fn: (...a: A) => Promise<T>, opts: UseCallOptions) {
  const [state, dispatch] = useReducer(callReducer as (s: CallState<T>, a: CallAction<T>) => CallState<T>, { status: "idle" } as CallState<T>);
  const alive = useRef(true);
  const seq = useRef(0);
  const busy = useRef(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const run = useCallback(async (...a: A): Promise<{ ok: true; value: T } | { ok: false }> => {
    if (busy.current) return { ok: false };
    busy.current = true;
    const mine = ++seq.current;
    dispatch({ type: "start" });
    try {
      const value = await fnRef.current(...a);
      if (alive.current && mine === seq.current) dispatch({ type: "ok", value });
      return { ok: true, value };
    } catch (e) {
      const o = optsRef.current;
      const message = e instanceof OnbUnavailableError && o.unavailable ? o.unavailable : errorText(e, o.fallback);
      if (alive.current && mine === seq.current) dispatch({ type: "fail", message });
      return { ok: false };
    } finally {
      busy.current = false;
    }
  }, []);
  const reset = useCallback(() => { seq.current++; dispatch({ type: "reset" }); }, []);
  return { state, run, reset };
}
