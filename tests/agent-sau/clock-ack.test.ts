// Giờ máy bị chỉnh: tin đã xem không hiện lại như mới, hẹn nhắc lại vẫn còn và vẫn đúng hạn.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { _resetAcks, ackNotice, isAcked, markSessionSeen, sessionSeenAt } from "../../src/main/app/notice-state";
import { followClock } from "../../src/main/app/clock-follow";
import { dueHandlers, snoozedUntil, snoozer } from "../../src/main/app/snooze-state";
import { ackKey } from "../../src/core/notify-class";
import { needStamp } from "../../src/core/snooze";
import { hook, World } from "./world";

const MIN = 60_000;
let dir: string, w: World;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-clock-")); w = new World(join(dir, "sessions.json")); followClock(w.store); _resetAcks(); snoozer.clear(); dueHandlers.length = 0; });
afterEach(() => { snoozer.clear(); dueHandlers.length = 0; _resetAcks(); w.dispose(); rmSync(dir, { recursive: true, force: true }); });

const s = () => w.store.get("s1")!;
const key = () => ackKey("wait", "s1", s().waitingSince!);
function waiting() {
  w.send(hook("s1", "SessionStart", w.now)); w.pass(1000); w.send(hook("s1", "UserPromptSubmit", w.now, { prompt: "a" })); w.pass(1000);
  w.send(hook("s1", "PreToolUse", w.now, { tool_name: "Bash", tool_use_id: "t", tool_input: { command: "ls" } }));
  w.ask(hook("s1", "PermissionRequest", w.now, { tool_name: "Bash", tool_input: { command: "ls" } }));
}

describe("chỉnh giờ máy khi đang có tin Cần bạn", () => {
  for (const d of [-300, -3_600_000, 300, 3_600_000]) it(`lệch ${d} ms: vẫn "đã xem", hẹn 30 phút vẫn còn và nổ đúng một lần`, () => {
    waiting(); w.pass(5000);
    ackNotice(key()); snoozer.snooze("s1", needStamp(s())!, 30);
    const due: boolean[] = []; dueHandlers.push((_id, stamp) => due.push(stamp === needStamp(s())));
    w.shiftWall(d); w.sweep();
    expect(isAcked(key())).toBe(true);
    expect(snoozedUntil(s())).toBeDefined();
    w.pass(29 * MIN); expect(due).toEqual([]); expect(snoozedUntil(s())).toBeDefined();
    w.pass(2 * MIN); expect(due).toEqual([true]); expect(snoozedUntil(s())).toBeUndefined();
  });
  it("lùi giờ: tin MỚI sau đó không bị dấu cũ che", () => {
    waiting(); w.pass(5000); ackNotice(key()); markSessionSeen("s1");
    const old = key();
    w.shiftWall(-4000); w.sweep();
    expect(sessionSeenAt("s1")).toBeLessThanOrEqual(w.now);
    w.broker.releaseAll(); w.pass(3000);
    w.send(hook("s1", "UserPromptSubmit", w.now, { prompt: "b" })); w.pass(1000);
    w.ask(hook("s1", "PermissionRequest", w.now, { tool_name: "Edit", tool_input: { file_path: "a.ts" } }));
    expect(s().state).toBe("waiting"); expect(key()).not.toBe(old); expect(isAcked(key())).toBe(false);
  });
});
