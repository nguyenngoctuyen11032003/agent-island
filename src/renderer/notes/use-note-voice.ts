import { useCallback, useEffect, useRef, useState } from "react";
import { MicSession, record, type MicPrefs, type RecordOpts } from "../voiceClient";
import type { NoteApi } from "./api";
import type { Tn } from "./i18n";
import { runMeetingNote, runVoiceNote, type NoteVoiceOutcome, type NoteVoicePhase, type RecordHandleLike } from "./voice-flow";

export type { NoteVoiceOutcome, NoteVoicePhase };

/**
 * Ghi âm giọng nói thành ghi chú (nối trạng thái React vào luồng thuần ở voice-flow.ts). Chỉ thu khi người dùng bấm `start`.
 * Dừng chắc chắn: nút Dừng, tự dừng khi ngừng nói, hết giờ tối đa (main báo `note:recording` off), đóng cửa sổ (nhả mic, hủy phiên).
 */
export function useNoteVoice(api: NoteApi, t: Tn, onOutcome: (o: NoteVoiceOutcome) => void) {
  const [phase, setPhase] = useState<NoteVoicePhase>("idle");
  const [level, setLevel] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const handle = useRef<RecordHandleLike | null>(null);
  const session = useRef<string | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const [meeting, setMeeting] = useState(false);
  const stopped = useRef(false);
  const outcome = useRef(onOutcome);
  outcome.current = onOutcome;
  const tRef = useRef(t);
  tRef.current = t;

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await runVoiceNote({
        api, t: tRef.current, record,
        prefs: () => window.island.invoke<MicPrefs>("voice:prefs").catch(() => ({ mic: "", noise: false })),
        setPhase: (p) => { if (alive.current) setPhase(p); },
        setLevel: (l) => { if (alive.current) setLevel(l); },
        setStartedAt: (n) => { if (alive.current) setStartedAt(n); },
        setHandle: (h) => { handle.current = h; },
        setSession: (id) => { session.current = id; },
        outcome: (o) => outcome.current(o),
        alive: () => alive.current,
      });
    } finally { busy.current = false; }
  }, [api]);

  /** Ghi cuộc họp liên tục tới khi bấm Dừng: mỗi đoạn nói được nhận dạng và nối vào ghi chú cuộc họp. */
  const startMeeting = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    stopped.current = false;
    setMeeting(true);
    try {
      await runMeetingNote({
        api, t: tRef.current,
        openMic: (p) => MicSession.open(p),
        record: (p, onLevel, o) => record(p, onLevel, { maxMs: o.maxMs, session: o.session as RecordOpts["session"] }),
        prefs: () => window.island.invoke<MicPrefs>("voice:prefs").catch(() => ({ mic: "", noise: false })),
        setPhase: (p) => { if (alive.current) setPhase(p); },
        setLevel: (l) => { if (alive.current) setLevel(l); },
        setStartedAt: (n) => { if (alive.current) setStartedAt(n); },
        setHandle: (h) => { handle.current = h; },
        setSession: (id) => { session.current = id; },
        outcome: (o) => outcome.current(o),
        alive: () => alive.current,
        isStopped: () => stopped.current,
      });
    } finally { busy.current = false; setMeeting(false); }
  }, [api]);

  /** Dừng và lưu (nếu có tiếng nói). */
  const stop = useCallback(() => { stopped.current = true; handle.current?.stop(); }, []);
  /** Hủy, không lưu gì. */
  const cancel = useCallback(() => { handle.current?.cancel(); }, []);

  // Main báo tắt ghi âm (hết giờ tối đa, tắt tính năng…) trong lúc đang thu: dừng ngay.
  useEffect(() => api.onRecording((s) => { if (!s.on) handle.current?.stop(); }), [api]);
  // Đóng cửa sổ giữa chừng: nhả mic và hủy phiên ở main.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      handle.current?.cancel();
      if (session.current) void api.voiceStop({ id: session.current });
    };
  }, [api]);

  return { phase, level, startedAt, meeting, start, startMeeting, stop, cancel };
}

/** Trạng thái đang ghi âm (cho chấm đỏ trên island): lấy từ sự kiện `note:recording`; hỏi trạng thái hiện tại một lần khi gắn (không quét thư mục). */
export function useNoteRecording(api: NoteApi): { on: boolean; startedAt: number } {
  const [s, setS] = useState({ on: false, startedAt: 0 });
  useEffect(() => api.onRecording(setS), [api]);
  useEffect(() => { let live = true; void api.list({ statusOnly: true }).then((r) => { if (live && r.ok && r.recording) setS(r.recording); }); return () => { live = false; }; }, [api]);
  return s;
}
