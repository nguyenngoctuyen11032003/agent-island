/** Pha hẹn giờ/tập trung đang chạy, cất ở `focus-run.json` để sống qua lần khởi động lại app. Bản mới đè bản cũ, không giữ `.bak`: phiên đã hủy không được sống lại. */
import type { RunStore } from "../modules/pomodoro";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";

export function openRunStore(file: string, log: (m: string) => void = () => {}): RunStore {
  return {
    load: () => readJsonSafe<object>(file, { label: "focus-run", shape: (v) => (v && typeof v === "object" ? v : undefined) }).value,
    save: (v) => { try { writeJsonAtomic(file, v, { backup: false }); } catch { log("tập trung: không cất được phiên đang chạy"); } },
  };
}
