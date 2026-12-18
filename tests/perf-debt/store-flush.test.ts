import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_MAX_WAIT_MS, SessionStore } from "../../src/main/store";
import type { Session } from "../../src/core/types";

let dir = "";
let file = "";
beforeEach(() => { vi.useFakeTimers(); dir = mkdtempSync(join(tmpdir(), "flush-")); file = join(dir, "sessions.json"); });
afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

const start = (s: SessionStore, id: string) => s.apply({ sessionId: id, type: "session_start", ts: Date.now(), source: "cli" });

describe("SessionStore: ghi đĩa không bị đói bởi dòng sự kiện liên tục", () => {
  it("sự kiện đến mỗi 333 ms vẫn ghi đĩa trong SAVE_MAX_WAIT_MS", () => {
    const s = new SessionStore(file);
    for (let t = 0; t <= SAVE_MAX_WAIT_MS + 1000 && !existsSync(file); t += 333) { start(s, "real-1"); vi.advanceTimersByTime(333); }
    expect(existsSync(file)).toBe(true);
    expect((JSON.parse(readFileSync(file, "utf8")) as Session[]).map((x) => x.id)).toEqual(["real-1"]);
  });
  it("một sự kiện đơn lẻ vẫn gộp 1 giây như cũ", () => {
    const s = new SessionStore(file);
    start(s, "real-2");
    vi.advanceTimersByTime(900);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(existsSync(file)).toBe(true);
  });
  it("sau mỗi lần ghi, hạn tối đa tính lại từ thay đổi kế tiếp", () => {
    const s = new SessionStore(file);
    start(s, "real-3"); vi.advanceTimersByTime(1100);
    expect(existsSync(file)).toBe(true);
    rmSync(file);
    start(s, "real-3");
    vi.advanceTimersByTime(900);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(existsSync(file)).toBe(true);
  });
});
