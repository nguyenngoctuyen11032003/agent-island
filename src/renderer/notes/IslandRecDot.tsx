import { useMemo } from "react";
import { RecordingDot } from "./NotesPanel";
import { createNoteApi } from "./api";
import { useNoteRecording } from "./use-note-voice";
import { useNotesT } from "./use-notes-t";

/** Island đang ghi âm? Chỉ nghe sự kiện, không timer. Gọi một lần ở App: chấm đổi chỗ (viên thuốc / bong bóng) mà không mất trạng thái. */
export function useIslandRecording(): boolean {
  const api = useMemo(() => createNoteApi(), []);
  return useNoteRecording(api).on;
}

/** Chấm đỏ "đang ghi âm" đặt lên island (Prompt 12.3). `inBubble`: nằm trong hàng của bong bóng chính thay vì neo ở mép phải island. */
export function IslandRecDot({ inBubble = false }: { inBubble?: boolean }) {
  const t = useNotesT();
  return <span className={inBubble ? "nte-bubble-rec" : "nte-island-rec"}><RecordingDot t={t} /></span>;
}
