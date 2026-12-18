import { randomBytes } from "node:crypto";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import { emptyState, sanitizeRunState, type RunState } from "../../core/startup-safe";

/**
 * Dấu vết các lần chạy (g12-install): ~/.agent-island/run-state.json. Ghi nguyên tử qua safe-fs; đọc có tự sửa (hỏng → bản tạm/.bak →
 * rỗng). KHÔNG BAO GIỜ ném: dấu vết hỏng không được làm app không khởi động. Không import electron.
 */
export interface RunStateStore {
  load(): RunState;
  save(s: RunState): void;
}

export function createRunStateStore(file: string, log: (m: string) => void = () => {}): RunStateStore {
  return {
    load() {
      try {
        const r = readJsonSafe<RunState>(file, { label: "run-state", shape: (v) => (v && typeof v === "object" && !Array.isArray(v) ? sanitizeRunState(v) : undefined) });
        return r.value ?? emptyState();
      } catch (e) { log(`đọc run-state lỗi: ${(e as Error).message}`); return emptyState(); }
    },
    save(s) {
      try { writeJsonAtomic(file, s, { space: 1, backup: false }); }
      catch (e) { log(`ghi run-state lỗi: ${(e as Error).message}`); }
    },
  };
}

export const newRunId = (): string => randomBytes(8).toString("hex");
