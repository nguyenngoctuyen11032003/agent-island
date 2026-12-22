import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reduce, tick } from "../../src/core/reducer";
import { drainSpoolInto } from "../../src/main/spool";
import { SessionStore } from "../../src/main/store";
import type { AgentEvent, Session } from "../../src/core/types";
import { ev, run } from "../roster/replay";

const T0 = 1_700_000_000_000;
const STALE = 120_000;

describe("reducer: vòng đời phiên (audit A2, A8, A9, A18)", () => {
  it("A9: SessionEnd của tiến trình CŨ (PID khác) tới sau SessionStart của tiến trình --resume không kết thúc phiên", () => {
    let s = run([ev("session_start", T0, { pid: 100 }), ev("prompt", T0 + 10, { pid: 100 })]);
    s = reduce(s, ev("session_start", T0 + 200, { pid: 200 }));
    s = reduce(s, ev("session_end", T0 + 190, { pid: 100 })); // sai thứ tự: sự kiện cũ tới muộn
    expect(s.state).not.toBe("ended");
    expect(s.pid).toBe(200);
  });
  it("A9: SessionEnd của chính PID hiện tại vẫn kết thúc phiên", () => {
    let s = run([ev("session_start", T0, { pid: 100 }), ev("prompt", T0 + 10, { pid: 100 })]);
    s = reduce(s, ev("session_end", T0 + 20, { pid: 100 }));
    expect(s.state).toBe("ended");
  });
  it("A2: Notification xin quyền đến muộn vài trăm ms (hook khởi động chậm) vẫn thành 'chờ bạn'", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 1000, { toolName: "Read", toolUseId: "r", agentId: "A" })]);
    s = reduce(s, ev("notification", T0 + 700, { notificationType: "permission_prompt", message: "cần quyền" }));
    expect(s.state).toBe("waiting");
  });
  it("A2: Notification quá cũ (hàng chục giây) thì vẫn bị bỏ qua", () => {
    let s = run([ev("prompt", T0), ev("tool_end", T0 + 60_000, { toolName: "Read", toolUseId: "r" })]);
    s = reduce(s, ev("notification", T0 + 1000, { notificationType: "permission_prompt", message: "cũ" }));
    expect(s.state).toBe("running");
  });
  it("A18: Notification lặp cùng lý do không đặt lại bộ đếm 'đã chờ'", () => {
    let s = run([ev("prompt", T0), ev("tool_start", T0 + 1, { toolName: "Bash", toolUseId: "b" }),
      ev("notification", T0 + 2000, { notificationType: "permission_prompt", message: "cần quyền" })]);
    s = reduce(s, ev("notification", T0 + 30_000, { notificationType: "permission_prompt", message: "cần quyền" }));
    expect(s.waitingSince).toBe(T0 + 2000);
  });
  it("A8: phiên không biết PID (Codex) chờ duyệt vài giờ vẫn là 'chờ bạn'", () => {
    const s = run([ev("prompt", T0), ev("notification", T0 + 10, { notificationType: "permission_prompt", message: "cần quyền" })]);
    expect(tick(s, { now: T0 + 3 * 3_600_000, staleMs: STALE }).state).toBe("waiting");
    expect(tick(s, { now: T0 + 12 * 3_600_000, staleMs: STALE }).state).toBe("stale");
  });
});

describe("kho phiên + spool (audit A5, A7)", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "g1-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("A7: phiên từ môi trường từ xa (WSL/SSH) mang PID máy khác không bị quét PID cục bộ kết thúc", () => {
    const store = new SessionStore(join(dir, "s.json"));
    const e: AgentEvent = { sessionId: "remote-1", type: "prompt", ts: Date.now(), source: "cli", cwd: "/home/u/proj", pid: 2_000_000_000, envLabel: "WSL: Ubuntu" };
    store.apply(e);
    store.sweep(Date.now() + 1000);
    expect(store.get("remote-1")?.state).not.toBe("ended");
    // đối chứng: phiên cục bộ có PID không tồn tại thì kết thúc
    store.apply({ ...e, sessionId: "local-1", envLabel: undefined });
    store.sweep(Date.now() + 1000);
    expect(store.get("local-1")?.state).toBe("ended");
    store.flush();
  });

  it("A5: spool được đọc lại khi app đang chạy và áp dụng đúng thứ tự", () => {
    const file = join(dir, "spool.ndjson");
    mkdirSync(dir, { recursive: true });
    const env = (ts: number, name: string) => JSON.stringify({ v: 1, ts, env: {}, payload: { hook_event_name: name, session_id: "x", cwd: "C:\\w\\a" } });
    appendFileSync(file, env(2, "Stop") + "\n" + env(1, "UserPromptSubmit") + "\n");
    const got: number[] = [];
    expect(drainSpoolInto((e) => got.push(e.ts as number), file)).toBe(2);
    expect(got).toEqual([1, 2]);
    expect(drainSpoolInto((e) => got.push(e.ts as number), file)).toBe(0); // đã xóa
  });
});

describe("tick: phiên hồi sinh không mất dấu", () => {
  it("phiên đã stale quay lại running khi có transcript mới", () => {
    const s: Session = tick(run([ev("prompt", T0)]), { now: T0 + 10 * STALE, staleMs: STALE });
    expect(s.state).toBe("stale");
    expect(tick(s, { now: T0 + 10 * STALE + 1000, staleMs: STALE, transcriptMtime: T0 + 10 * STALE }).state).toBe("running");
  });
});
