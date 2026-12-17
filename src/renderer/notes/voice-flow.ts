import type { NoteApi, VoiceStopReply } from "./api";
import type { Tn } from "./i18n";
import { failText } from "./model";

/** Phần thuần (không React, không trình duyệt) của luồng ghi âm → ghi chú, để test bằng đồ giả. Hook ở use-note-voice.ts chỉ nối trạng thái. */

export type NoteVoicePhase = "idle" | "starting" | "rec" | "work";
export interface NoteVoiceOutcome { kind: "saved" | "empty" | "problem"; message: string }
export interface MicPrefsLike { mic: string; noise: boolean }
export interface RecordingLike { wav: ArrayBuffer; heard: boolean; ms: number }
export interface RecordHandleLike { done: Promise<RecordingLike | null>; stop(): void; cancel(): void }

export interface VoiceFlowDeps {
  api: NoteApi;
  t: Tn;
  /** record() của voiceClient (mở mic). */
  record(prefs: MicPrefsLike, onLevel: (l: number) => void, opts: { maxMs: number }): Promise<RecordHandleLike>;
  prefs(): Promise<MicPrefsLike>;
  setPhase(p: NoteVoicePhase): void;
  setLevel(l: number): void;
  setStartedAt(ms: number): void;
  /** Tay cầm thu đang mở (null khi xong) để nút Dừng/Hủy và sự kiện hết giờ điều khiển được. */
  setHandle(h: RecordHandleLike | null): void;
  /** Mã phiên ở main (null khi xong) để đóng cửa sổ thì hủy phiên. */
  setSession(id: string | null): void;
  outcome(o: NoteVoiceOutcome): void;
  /** Cửa sổ còn sống? Hết sống thì không cập nhật trạng thái nữa. */
  alive(): boolean;
}

function reportStop(d: VoiceFlowDeps, r: VoiceStopReply) {
  if (!r.ok) d.outcome({ kind: "problem", message: failText(d.t, r) });
  else if (r.saved) d.outcome({ kind: "saved", message: d.t("voiceSaved") });
  else if (r.empty) d.outcome({ kind: "empty", message: d.t("voiceEmpty") });
}

/**
 * Một lượt ghi âm. Thứ tự bảo đảm "không ghi khi chưa bấm / chưa được phép":
 *  1. xin phiên ở main (note:voiceStart): bị từ chối (tắt trong Cài đặt, chưa cài whisper…) thì KHÔNG mở mic;
 *  2. mở mic bằng record(); lỗi → hủy phiên ở main;
 *  3. thu đến khi dừng (nút, ngừng nói, hết giờ tối đa);
 *  4. gửi WAV về main (note:voiceStop) nhận dạng cục bộ và lưu; không nghe thấy tiếng nói thì hủy, không gửi âm thanh.
 */
export async function runVoiceNote(d: VoiceFlowDeps): Promise<void> {
  d.setPhase("starting");
  let id: string | null = null;
  try {
    const s = await d.api.voiceStart();
    if (!s.ok) { d.outcome({ kind: "problem", message: failText(d.t, s) }); d.setPhase("idle"); return; }
    id = s.id;
    d.setSession(id);
    d.setStartedAt(s.startedAt);
    const prefs = await d.prefs();
    let h: RecordHandleLike;
    try { h = await d.record(prefs, (l) => { if (d.alive()) d.setLevel(l); }, { maxMs: s.maxMs }); }
    catch { await d.api.voiceStop({ id }); d.outcome({ kind: "problem", message: d.t("micDenied") }); d.setPhase("idle"); return; }
    d.setHandle(h);
    if (d.alive()) d.setPhase("rec");
    const rec = await h.done;
    d.setHandle(null);
    if (!rec || !rec.heard) {
      await d.api.voiceStop({ id });
      if (d.alive()) { if (rec) d.outcome({ kind: "empty", message: d.t("voiceEmpty") }); d.setPhase("idle"); }
      return;
    }
    if (d.alive()) d.setPhase("work");
    reportStop(d, await d.api.voiceStop({ id, wav: rec.wav }));
    if (d.alive()) d.setPhase("idle");
  } finally {
    d.setHandle(null);
    d.setSession(null);
    d.setLevel(0);
  }
}
