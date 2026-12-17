import { DEFAULT_NOTES_SETTINGS, type NotesSettings } from "../../core/m8-types";
import { isValidAccelerator } from "../../core/hotkey";
import { defineFragment } from "./types";
import { bool, record, str } from "./validate";

/** Ghi chú M8 (12.3): Markdown cục bộ, không đồng bộ đám mây. Ghi âm chỉ khi bấm bắt đầu. */
const notes = defineFragment<NotesSettings>({
  ns: "notes",
  defaults: DEFAULT_NOTES_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    const key = typeof r.quickHotkey === "string" ? r.quickHotkey.trim() : undefined;
    return {
      enabled: bool(r.enabled, fb.enabled),
      dir: str(r.dir, 400, fb.dir),
      exportDir: str(r.exportDir, 400, fb.exportDir),
      autoTagApp: bool(r.autoTagApp, fb.autoTagApp),
      quickHotkey: key === undefined ? fb.quickHotkey : key === "" ? "" : isValidAccelerator(key) ? key : fb.quickHotkey,
      voice: bool(r.voice, fb.voice),
    };
  },
  dataNotice: {
    vi: "Ghi chú: file Markdown trong thư mục bạn chọn (mặc định Documents/AgentIsland-Notes). Thẻ ứng dụng (tên ứng dụng đang dùng) tắt được. Ghi âm chạy cục bộ và chỉ khi bạn bấm.",
    en: "Notes: Markdown files in the folder you choose (default Documents/AgentIsland-Notes). The app tag (foreground app name) can be turned off. Voice recording is local and only when you press the button.",
  },
});
export default notes;
