import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { OrbAnchor } from "../../core/orb-geometry";
import { orbEnter, orbLeave, loadAnchor, saveAnchor } from "./bridge";
import { initialPhase, isTimedPhase, phaseMs, phaseReduce, phaseView, type OrbPhase, type OrbWant, type PhaseView } from "./phase";

/** Neo mặc định giữa-trên = đúng chỗ viên thuốc: chuyển liền mạch được. */
const sameAsIsland = (a: OrbAnchor) => a.edge === "top" && Math.abs(a.t - 0.5) < 0.02;

export interface OrbController {
  phase: OrbPhase;
  view: PhaseView;
  /** Neo hiện tại (đã nhớ). */
  anchor: OrbAnchor;
  setAnchor(a: OrbAnchor): void;
  /** Đang trong bất kỳ bước nào của chế độ orb (khác "off"). */
  active: boolean;
}

/**
 * Điều phối chuyển island ⇄ orb phía renderer (máy trạng thái thuần ở phase.ts). Việc đổi cỡ cửa sổ (qua main) chỉ xảy ra
 * khi không có gì nhìn thấy (đĩa đã mờ / orb đã mờ), nên không nháy.
 * `want`: "orb" khi Island thông minh muốn thu về orb; "normal" còn lại. `seamless`: island căn giữa cửa sổ (đĩa đứng đúng chỗ orb sẽ hiện).
 */
export function useOrb(want: OrbWant, reduced: boolean, seamless = false): OrbController {
  const [st, dispatch] = useReducer(phaseReduce, initialPhase);
  const [anchor, setAnchorState] = useState<OrbAnchor>(loadAnchor);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const setAnchor = useCallback((a: OrbAnchor) => { anchorRef.current = a; setAnchorState(a); saveAnchor(a); }, []);

  const seamlessRef = useRef(seamless);
  seamlessRef.current = seamless;
  useEffect(() => { dispatch({ type: "want", want, seamless: seamlessRef.current && sameAsIsland(anchorRef.current) }); }, [want]);

  // Bước có hẹn giờ.
  useEffect(() => {
    if (!isTimedPhase(st.phase)) return;
    const t = setTimeout(() => dispatch({ type: "timer" }), phaseMs(st.phase, reduced));
    return () => clearTimeout(t);
  }, [st.phase, reduced]);

  // Bước gọi main (đổi cỡ cửa sổ). Chạy đúng một lần cho mỗi lần vào bước (phase không đổi cho tới khi xong).
  const busy = useRef<OrbPhase | null>(null);
  useEffect(() => {
    if (st.phase !== "entering" && st.phase !== "restoring") { busy.current = null; return; }
    if (busy.current === st.phase) return;
    busy.current = st.phase;
    if (st.phase === "entering") {
      void orbEnter(anchorRef.current).then((r) => {
        if (r.ok) setAnchor(r.anchor);
        dispatch({ type: "window-done", ok: r.ok });
      });
    } else if (st.windowed) {
      void orbLeave().then(() => dispatch({ type: "window-done", ok: true }));
    } else {
      dispatch({ type: "window-done", ok: true });
    }
  }, [st.phase, st.windowed, setAnchor]);

  return { phase: st.phase, view: phaseView(st), anchor, setAnchor, active: st.phase !== "off" };
}
