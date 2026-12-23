import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderProbe } from "../../src/core/agent-mode";
import { Detector } from "../../src/main/providers/cli-base";
import { workReadiness } from "../../src/main/providers/agent/readiness";
import { CWD, L, rig } from "./helpers";

/** Vòng đời việc giao từ chat: dừng lúc đang khởi động, đổi dự án, đổi mức quyền, phiên đang đóng, báo cáo dài. */
type Res = { convId: string; ok: boolean; text: string };
const OK = { claude: { installed: true, loggedIn: true }, codex: { installed: true, loggedIn: true } } as { claude: ProviderProbe; codex: ProviderProbe };
const withResults = (over: Parameters<typeof rig>[0] = {}) => {
  const results: Res[] = [];
  const r = rig({ ...over, settings: { enabled: false, ...(over.settings ?? {}) }, deps: { ...(over.deps ?? {}), chatResult: (x) => { results.push(x); } } });
  return { ...r, results };
};
/** Dò CLI chậm (máy yếu, vừa mở máy): cho phép làm gì đó trong lúc đang khởi động. */
const slow = () => {
  let open = () => {};
  const gate = new Promise<void>((r) => { open = r; });
  return { ...withResults({ deps: { probes: async () => { await gate; return OK; } } }), open: () => open() };
};
const go = { task: "sửa lỗi đăng nhập", cwd: CWD, chat: true, level: "full", convId: "c1", provider: "claude" } as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("bảo dừng khi việc còn đang khởi động", () => {
  it("không mở CLI nữa, báo đã dừng về cuộc trò chuyện", async () => {
    const r = slow();
    const p = r.svc.start(go);
    expect(r.svc.activeTask()).toMatchObject({ convId: "c1", state: "running", task: go.task });
    expect(r.svc.stopTask("c1")).toBe(true);
    r.open(); await p;
    expect(r.spawned).toHaveLength(0);
    expect(r.results).toHaveLength(1);
    expect(r.results[0]!.text).toMatch(/Đã dừng theo yêu cầu/);
    expect(r.svc.busy).toBe(false);
    expect((await r.svc.start(go)).ok).toBe(true); // lần sau vẫn làm được
    expect(r.spawned).toHaveLength(1);
  });
  it("cuộc trò chuyện khác bảo dừng thì không đụng việc này", async () => {
    const r = slow();
    const p = r.svc.start(go);
    expect(r.svc.stopTask("c2")).toBe(false);
    r.open(); await p;
    expect(r.spawned).toHaveLength(1);
  });
  it("thoát ứng dụng lúc đang khởi động ⇒ không để lại CLI mồ côi", async () => {
    const r = slow();
    const p = r.svc.start(go);
    r.svc.dispose(); r.open(); await p;
    expect(r.spawned).toHaveLength(0);
  });
  it("nói thêm yêu cầu lúc đang khởi động ⇒ đi cùng việc đó, không bị từ chối", async () => {
    const r = slow();
    const p = r.svc.start(go);
    expect(r.svc.steer("nhớ chạy cả test", "c1").ok).toBe(true);
    r.open(); await p;
    expect(JSON.stringify(r.procs[0]!.written)).toContain("nhớ chạy cả test");
    expect(JSON.stringify(r.procs[0]!.written)).toContain(go.task);
  });
});

it("dừng lúc đang khởi động rồi giao việc mới ngay ⇒ việc mới không bị nuốt vào việc đã dừng", async () => {
  const r = slow();
  const p = r.svc.start(go);
  r.svc.stopTask("c1");
  expect(r.svc.steer("viết README", "c1").ok).toBe(false);
  const next = r.svc.start({ ...go, task: "viết README" });
  r.open(); await p; await next; await vi.advanceTimersByTimeAsync(10);
  expect(r.spawned).toHaveLength(1);
  expect(JSON.stringify(r.procs[0]!.written)).toContain("viết README");
});

describe("mất mạng, hết hạn mức giữa chừng", () => {
  it.each([
    ["API Error: Unable to connect to API. Check your internet connection", /Không kết nối được tới Claude/],
    ["You've hit your 5-hour limit · resets 11:50pm", /giới hạn sử dụng.*resets 11:50pm/],
    ["Not logged in · Please run /login", /chưa đăng nhập.*claude auth login/s],
  ])("%s ⇒ báo đúng nguyên nhân kèm phần đã làm; việc sau vẫn chạy", async (text, want) => {
    const r = withResults();
    await r.svc.start(go);
    for (const l of L.delta("Đã sửa xong tệp login.ts, đang chạy test.")) r.procs[0]!.out(l);
    r.procs[0]!.out(L.end(text, { is_error: true, subtype: "error" }));
    expect(r.results).toHaveLength(1);
    expect(r.results[0]).toMatchObject({ ok: false });
    expect(r.results[0]!.text).toMatch(want);
    expect(r.results[0]!.text).toContain("Đã sửa xong tệp login.ts");
    expect((await r.svc.start({ ...go, task: "làm tiếp" })).ok).toBe(true);
    expect(JSON.stringify(r.procs[1]!.written)).toContain("Đã sửa xong tệp login.ts");
  });
});

describe("cùng cuộc trò chuyện nhưng khác dự án", () => {
  const blog = { ...go, task: "chạy test", cwd: "C:/work/blog", dirChosen: true } as const;
  it("xong việc ở dự án này rồi giao việc ở dự án khác ⇒ chạy đúng thư mục mới, vẫn biết việc trước", async () => {
    const r = withResults();
    await r.svc.start(go);
    r.procs[0]!.out(L.end("đã sửa xong"));
    expect((await r.svc.start(blog)).ok).toBe(true);
    expect(r.spawned).toHaveLength(2);
    expect(r.spawned[1]!.cwd).toBe(resolve("C:/work/blog"));
    expect(JSON.stringify(r.procs[1]!.written)).toContain("đã sửa xong");
  });
  it("đang làm dở ở dự án này ⇒ việc ở dự án khác xếp hàng, không chen nhầm", async () => {
    const r = withResults();
    await r.svc.start(go);
    expect(await r.svc.start(blog)).toMatchObject({ ok: true, queued: true });
    r.procs[0]!.out(L.end("xong"));
    await vi.advanceTimersByTimeAsync(10);
    expect(r.spawned[1]?.cwd).toBe(resolve("C:/work/blog"));
  });
  it("không nói dự án, hoặc nói lại đúng dự án đang mở ⇒ vẫn nối tiếp phiên cũ", async () => {
    const r = withResults();
    await r.svc.start(go);
    r.procs[0]!.out(L.end("xong"));
    await r.svc.start({ ...go, task: "tiếp", cwd: "C:/mac-dinh" });
    r.procs[0]!.out(L.end("xong 2"));
    await r.svc.start({ ...go, task: "tiếp nữa", cwd: "c:/WORK/proj/", dirChosen: true });
    expect(r.spawned).toHaveLength(1);
  });
});

it("người dùng hạ mức quyền giữa hai lượt ⇒ lượt sau chạy theo mức mới", async () => {
  const r = withResults();
  await r.svc.start(go);
  r.procs[0]!.out(L.end("xong"));
  await r.svc.start({ ...go, task: "xóa thư mục build", level: "ask" });
  expect(r.svc.view()).toMatchObject({ level: "ask", state: "running" });
  expect(r.spawned).toHaveLength(2);
});

it("phiên nhàn rỗi đang đóng mà có tin tiếp ⇒ mở phiên mới kèm bối cảnh, không báo bận hay lỗi", async () => {
  const r = withResults();
  await r.svc.start(go);
  r.procs[0]!.out(L.end("đã sửa xong"));
  await vi.advanceTimersByTimeAsync(5 * 60_000 + 10);
  expect(r.procs[0]!.inputEnded).toBe(true); // đã khép đầu vào, tiến trình chưa thoát hẳn
  expect(r.svc.activeTask()).toBeNull();
  expect(await r.svc.start({ ...go, task: "làm tiếp" })).toMatchObject({ ok: true });
  expect(r.spawned).toHaveLength(2);
  expect(JSON.stringify(r.procs[1]!.written)).toContain("đã sửa xong");
  expect(r.results.every((x) => x.ok)).toBe(true);
});

it("báo cáo dài về đủ cuộc trò chuyện, không cụt ở 4000 ký tự", async () => {
  const r = withResults();
  await r.svc.start(go);
  const long = `Bảng so sánh ${"dòng dữ liệu. ".repeat(600)}KẾT LUẬN: chọn B`;
  r.procs[0]!.out(L.end(long));
  expect(r.results[0]!.text).toBe(long);
});

describe("dò CLI", () => {
  const status = (loggedIn: boolean) => async () => ({ claude: { installed: true, loggedIn } });
  it("lúc đầu chưa đăng nhập, sau đó đăng nhập ⇒ trợ lý biết mình làm được việc mà không cần mở lại app", async () => {
    let probes = status(false), t = 0;
    const w = workReadiness(() => probes(), () => t);
    w.check(); await vi.advanceTimersByTimeAsync(0);
    expect(w.ready()).toBe(false);
    probes = status(true); t = 10_000;
    w.ready(); await vi.advanceTimersByTimeAsync(0);
    expect(w.ready()).toBe(true);
  });
  const detector = (login: () => Promise<string>) => new Detector("claude", "claude", () => "", ["auth"], (x) => x.out === "yes", {
    find: async () => ({ exe: "x", via: "path" }) as never,
    exec: async (_e: string, a: string[]) => ({ code: 0, out: a.includes("--version") ? "1.0" : await login(), err: "" }) as never, now: () => 0,
  } as never);
  it("đăng nhập xong đúng lúc một lượt dò cũ đang chạy ⇒ không giữ kết quả “chưa đăng nhập”", async () => {
    let open = (_: string) => {};
    const answers = [new Promise<string>((r) => { open = r; }), Promise.resolve("yes")];
    const d = detector(() => answers.shift()!);
    const old = d.get();
    await vi.advanceTimersByTimeAsync(0);
    d.refresh();
    const fresh = d.get();
    open("no"); await old;
    expect((await fresh).status.loggedIn).toBe(true);
    expect((await d.get()).status.loggedIn).toBe(true);
  });
});
