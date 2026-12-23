import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { OrbAnchor } from "../../core/orb-geometry";
import { DEFAULT_SPOT, loadAnchor, onOrbSpot, orbEnter, orbLeave, saveAnchor, type OrbSpot } from "./bridge";
import { orbDragState } from "./drag-state";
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
  /** Chỗ của khung chữ quanh quả cầu khi `chat`. */
  spot: OrbSpot;
  /** Bố cục trò chuyện còn áp dụng: giữ tới khi main đã thu cửa sổ xong (bỏ sớm thì quả cầu nhảy về giữa cửa sổ lớn trong vài khung hình). */
  chat: boolean;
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
  const [spot, setSpot] = useState<OrbSpot>(DEFAULT_SPOT);
  const [wide, setWide] = useState(false);
  useEffect(() => { if (st.phase === "off") setWide(false); }, [st.phase]);
  useEffect(() => { dispatch({ type: "want", want, seamless: seamlessRef.current && !chatRef.current && sameAsIsland(anchorRef.current) }); }, [want]);
  // Thả sau khi kéo hoặc đổi màn hình: main có thể lật phía khung chữ và báo đúng lúc cửa sổ đứng yên.
  useEffect(() => onOrbSpot(setSpot), []);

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
      const big = chatRef.current;
      void orbEnter(anchorRef.current, big).then((r) => {
        setWide(big);
        if (r.ok) { setAnchor(r.anchor); if (r.spot) setSpot(r.spot); }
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
    const apply = () => {
      appliedChat.current = chat;
      void orbEnter(anchorRef.current, chat).then((r) => { setWide(chat); if (r.ok) { setAnchor(r.anchor); if (r.spot) setSpot(r.spot); } });
    };
    if (!orbDragState.active) { apply(); return; }
    // Đang kéo Orb: đổi cỡ lúc này sẽ hủy cú kéo. Đợi thả và trượt vào cạnh xong.
    let free = false;
    const t = setInterval(() => { if (orbDragState.active) { free = false; return; } if (!free) { free = true; return; } clearInterval(t); apply(); }, 250);
    return () => clearInterval(t);
  }, [st.phase, st.windowed, chat, setAnchor]);

  return { phase: st.phase, view: phaseView(st), anchor, setAnchor, active: st.phase !== "off", spot, chat: chat || wide };
}
