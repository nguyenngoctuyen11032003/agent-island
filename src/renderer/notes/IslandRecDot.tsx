import { useMemo } from "react";
import { RecordingDot } from "./NotesPanel";
import { createNoteApi } from "./api";
import { useNoteRecording } from "./use-note-voice";
import { useNotesT } from "./use-notes-t";

/** Chấm đỏ "đang ghi âm" đặt lên island (Prompt 12.3). Không hiện gì khi không ghi; chỉ nghe sự kiện, không timer. */
export function IslandRecDot() {
  const api = useMemo(() => createNoteApi(), []);
  const rec = useNoteRecording(api);
  const t = useNotesT();
  if (!rec.on) return null;
  return <span className="nte-island-rec"><RecordingDot t={t} /></span>;
}
