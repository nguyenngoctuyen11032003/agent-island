// Cho bong bóng chat: trợ lý đang điều khiển máy tới đâu (cu:control) và thẻ duyệt việc rủi ro cao đang chờ (cu:state).
import { useEffect, useState } from "react";
import type { CuControlPhase, CuControlView, CuPromptView, CuStatusView } from "../../core/cu/types";
import { cuClient } from "./client";
import { promptOf } from "./model";

export const phaseOf = (v: CuControlView | null | undefined): CuControlPhase => (v?.phase === "working" || v?.phase === "paused" ? v.phase : "idle");

export function useCuControl(): { phase: CuControlPhase; ask: CuPromptView | null; step: string } {
  const [phase, setPhase] = useState<CuControlPhase>("idle");
  const [ask, setAsk] = useState<CuPromptView | null>(null);
  // Lời dẫn bước gần nhất: giữa hai bước main xóa `current`, giữ lại để chữ không nhấp nháy.
  const [step, setStep] = useState("");
  useEffect(() => {
    // Sự kiện tới trước lời gọi đọc lúc đầu thì sự kiện mới hơn.
    let live = true, pushedPhase = false, pushedState = false;
    const take = (s: CuStatusView | null) => { const now = s?.session?.current; if (now) setStep(now); const n = promptOf(s); setAsk((p) => (p && n && p.id === n.id && p.voiceHint === n.voiceHint ? p : n)); };
    const offControl = cuClient.onControl((v) => { pushedPhase = true; setPhase(phaseOf(v)); if (phaseOf(v) === "idle") setStep(""); });
    const offState = cuClient.onState((s) => { pushedState = true; take(s); });
    void cuClient.controlStatus().then((v) => { if (live && !pushedPhase) setPhase(phaseOf(v)); });
    void cuClient.status().then((s) => { if (live && !pushedState) take(s); });
    return () => { live = false; offControl(); offState(); };
  }, []);
  return { phase, ask, step };
}
