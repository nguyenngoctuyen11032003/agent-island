// App tắt lâu, sự kiện của phiên nằm trong spool: đọc lại không được làm phiên đã chết sống lại rồi kẹt (thôi dò PID) hàng chục giờ.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { hook, World } from "./world";

const MIN = 60_000, PID = 4242;
let dir: string, w: World;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-spool-")); w = new World(join(dir, "sessions.json")); });
afterEach(() => { w.dispose(); rmSync(dir, { recursive: true, force: true }); });

const ev = (name: string, x: Record<string, unknown> = {}, ts = w.now): HookEnvelope => hook("s1", name, ts, x, { claudePid: PID });
const LAST: Record<string, Record<string, unknown>> = {
  Stop: { last_assistant_message: "Xong." },
  Notification: { notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" },
  PreToolUse: { tool_name: "Bash", tool_use_id: "t1", tool_input: { command: "npm test" } },
};
/** Đang làm việc, app tắt `offMin` phút; 10 phút sau khi app tắt phiên còn gửi `name` (vào spool). */
function offline(name: string, offMin: number, alive: boolean) {
  w.alive.add(PID);
  w.send(ev("SessionStart", { source: "startup" })); w.pass(1000); w.send(ev("UserPromptSubmit", { prompt: "làm việc" })); w.pass(1000);
  const ts = w.now + 10 * MIN;
  if (!alive) w.alive.delete(PID);
  w.restart(offMin * MIN);
  w.send(ev(name, LAST[name], ts)); // như index.ts: load → đọc spool → quét
  w.sweep();
}
const state = () => w.store.get("s1")?.state;

describe("đọc lại spool sau khi app tắt lâu", () => {
  for (const name of Object.keys(LAST)) {
    for (const off of [31, 600]) it(`${name}, app tắt ${off} phút, PID đã chết → phiên kết thúc và nằm yên`, () => {
      offline(name, off, false);
      expect(state()).toBe("ended");
      for (let i = 0; i < 6; i++) { w.pass(20 * MIN); w.sweep(); }
      expect(state()).toBe("ended");
      expect(w.board().counts).toMatchObject({ needs: 0, running: 0, done: 0 });
    });
    it(`${name}, PID còn sống → phiên vẫn sống đúng trạng thái, đóng cửa sổ sau đó thì kết thúc`, () => {
      offline(name, 60, true);
      expect(state()).toBe({ Stop: "done", Notification: "waiting", PreToolUse: "running" }[name]);
      w.alive.delete(PID); w.pass(20_000); w.sweep();
      expect(state()).toBe("ended");
    });
  }

  it("PID là shell trung gian (đã chết) mà phiên còn gửi sự kiện SAU khi mở app: vẫn được coi là sống như trước", () => {
    offline("Stop", 60, false);
    expect(state()).toBe("ended");
    w.pass(5000); w.send(ev("UserPromptSubmit", { prompt: "tiếp" })); w.sweep();
    expect(state()).toBe("running");
    w.pass(5000); w.send(ev("Stop", LAST.Stop)); w.pass(20_000); w.sweep();
    expect(state()).toBe("done");
  });
  it("app đang chạy: quét thấy PID chết rồi sự kiện mới tới → không dò PID đó nữa", () => {
    w.send(ev("SessionStart", { source: "startup" })); w.pass(1000); w.sweep();
    expect(state()).toBe("ended");
    w.pass(1000); w.send(ev("Notification", LAST.Notification)); w.sweep();
    expect(state()).toBe("waiting");
  });
});
