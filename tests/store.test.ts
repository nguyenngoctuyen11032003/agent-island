import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isFakeSession, SessionStore } from "../src/main/store";
import type { Session } from "../src/core/types";

let dir = "";
let file = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "store-")); file = join(dir, "sessions.json"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const sess = (o: Partial<Session>): Session => ({
  id: "real-1", projectName: "p", cwd: "C:\\p", source: "cli", state: "running", startedAt: 0, lastEventAt: Date.now(),
  timeline: [], subagents: [], stats: { toolCalls: 0, filesEdited: 0 }, seen: [], ...o,
});

describe("phiên giả (demo/simulate)", () => {
  it("nhận diện theo tiền tố", () => {
    expect(isFakeSession("demo-1")).toBe(true);
    expect(isFakeSession("sim-cpk1p")).toBe(true);
    expect(isFakeSession("8af1be86-6430")).toBe(false);
  });
  it("không bao giờ nạp lại từ đĩa, kể cả khi đã lỡ bị lưu trước đây", () => {
    writeFileSync(file, JSON.stringify([sess({ id: "demo-1", state: "waiting" }), sess({ id: "sim-x", state: "done" }), sess({ id: "real-1" })]));
    const s = new SessionStore(file);
    s.load();
    expect(s.all().map((x) => x.id)).toEqual(["real-1"]);
  });
  it("không bao giờ ghi ra đĩa", () => {
    const s = new SessionStore(file);
    s.apply({ sessionId: "demo-1", type: "session_start", ts: Date.now(), source: "cli" });
    s.apply({ sessionId: "real-2", type: "session_start", ts: Date.now(), source: "cli" });
    expect(s.all()).toHaveLength(2);
    s.flush();
    expect(JSON.parse(readFileSync(file, "utf8")).map((x: Session) => x.id)).toEqual(["real-2"]);
  });
});

describe("nạp lại phiên cũ", () => {
  it("phiên đang chạy/chờ đã im lặng quá 30 phút và không còn tiến trình thì được kết thúc", () => {
    const old = Date.now() - 45 * 60_000;
    writeFileSync(file, JSON.stringify([sess({ id: "a", state: "waiting", lastEventAt: old, waitingMessage: "Cần quyền" }), sess({ id: "b", state: "running", lastEventAt: old, pid: 2_147_483_000 })]));
    const s = new SessionStore(file);
    s.load();
    expect(s.get("a")).toMatchObject({ state: "ended", endedAt: old, waitingMessage: undefined });
    expect(s.get("b")!.state).toBe("ended");
  });
  it("phiên mới hoặc còn tiến trình sống thì giữ nguyên", () => {
    writeFileSync(file, JSON.stringify([sess({ id: "fresh", state: "waiting" }), sess({ id: "alive", state: "running", lastEventAt: Date.now() - 45 * 60_000, pid: process.pid })]));
    const s = new SessionStore(file);
    s.load();
    expect(s.get("fresh")!.state).toBe("waiting");
    expect(s.get("alive")!.state).toBe("running");
  });
});

describe("permissionResolved (E2E-06)", () => {
  it("phiên đang chờ quyền -> running và phát onChange; phiên khác/không chờ thì im lặng", () => {
    const st = new SessionStore(file);
    st.apply({ sessionId: "a", type: "notification", ts: 1, source: "cli", notificationType: "permission_prompt", message: "x" });
    expect(st.get("a")?.state).toBe("waiting");
    let n = 0; st.onChange = () => { n++; };
    st.permissionResolved("a");
    expect(st.get("a")?.state).toBe("running");
    expect(n).toBe(1);
    st.permissionResolved("a"); st.permissionResolved("zzz");
    expect(n).toBe(1);
  });
});
