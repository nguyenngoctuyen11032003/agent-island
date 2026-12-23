// Tắt "Lưu bản rút gọn của prompt" phải xóa cả prompt đã ghi xuống đĩa.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SessionStore } from "../src/main/store";

describe("SessionStore.forgetPrompts", () => {
  it("xóa tên việc và dòng prompt trong bộ nhớ, trên đĩa và bản .bak", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-prompt-"));
    const file = join(dir, "sessions.json");
    const store = new SessionStore(file, undefined);
    store.apply({ type: "prompt", sessionId: "s1", ts: Date.now(), message: "bi-mat-prompt", source: "cli", cwd: "x" } as never);
    store.flush();
    writeFileSync(`${file}.bak`, readFileSync(file));
    store.forgetPrompts();
    expect(store.get("s1")!.taskTitle).toBeUndefined();
    expect(readFileSync(file, "utf8")).not.toContain("bi-mat-prompt");
    expect(existsSync(`${file}.bak`)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});
