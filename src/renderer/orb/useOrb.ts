import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { OrbAnchor, OrbSide } from "../../core/orb-geometry";
import { onOrbSide, orbEnter, orbLeave, loadAnchor, saveAnchor } from "./bridge";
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
  /** Phía có bong bóng phụ đề khi `chat` (cửa sổ rộng); Orb nằm ở phía còn lại. */
  side: OrbSide;
}

/**
 * Điều phối chuyển island ⇄ orb phía renderer (máy trạng thái thuần ở phase.ts). Việc đổi cỡ cửa sổ (qua main) chỉ xảy ra
 * khi không có gì nhìn thấy (đĩa đã mờ / orb đã mờ), nên không nháy.
 * `want`: "orb" khi Island thông minh muốn thu về orb; "normal" còn lại. `seamless`: island căn giữa cửa sổ (đĩa đứng đúng chỗ orb sẽ hiện).
 * `chat`: bóng trò chuyện với AI — cửa sổ orb rộng thêm để chứa bong bóng phụ đề (không liền mạch với đĩa island: đĩa mờ đi trước khi đổi cỡ).
 * Đổi `chat` khi Orb đã hiện thì main đặt lại cỡ cửa sổ (Orb đứng nguyên chỗ).
 */
export function useOrb(want: OrbWant, reduced: boolean, seamless = false, chat = false): OrbController {
  const [st, dispatch] = useReducer(phaseReduce, initialPhase);
  const [anchor, setAnchorState] = useState<OrbAnchor>(loadAnchor);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const setAnchor = useCallback((a: OrbAnchor) => { anchorRef.current = a; setAnchorState(a); saveAnchor(a); }, []);

  const seamlessRef = useRef(seamless);
  seamlessRef.current = seamless;
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const appliedChat = useRef(false);
  const [side, setSide] = useState<OrbSide>("right");
  useEffect(() => { dispatch({ type: "want", want, seamless: seamlessRef.current && !chatRef.current && sameAsIsland(anchorRef.current) }); }, [want]);
  // Thả sau khi kéo: main có thể đổi phía bong bóng; đợi cú trượt vào cạnh xong (≈ 200 ms) rồi mới đổi bên để Orb không nhảy.
  useEffect(() => onOrbSide((s) => { if (s) setTimeout(() => setSide(s), 200); }), []);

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
      appliedChat.current = chatRef.current;
      void orbEnter(anchorRef.current, chatRef.current).then((r) => {
        if (r.ok) { setAnchor(r.anchor); if (r.side) setSide(r.side); }
        dispatch({ type: "window-done", ok: r.ok });
      });
    } else if (st.windowed) {
      void orbLeave().then(() => dispatch({ type: "window-done", ok: true }));
    } else {
      dispatch({ type: "window-done", ok: true });
    }
  }, [st.phase, st.windowed, setAnchor]);

  // Đổi chế độ bóng trò chuyện khi Orb đã đứng trong cửa sổ orb: đặt lại cỡ cửa sổ (idempotent, Orb đứng nguyên chỗ).
  useEffect(() => {
    if (st.phase !== "orb" || !st.windowed || appliedChat.current === chat) return;
    appliedChat.current = chat;
    void orbEnter(anchorRef.current, chat).then((r) => { if (r.ok) { setAnchor(r.anchor); if (r.side) setSide(r.side); } });
  }, [st.phase, st.windowed, chat, setAnchor]);

  return { phase: st.phase, view: phaseView(st), anchor, setAnchor, active: st.phase !== "off", side };
}
