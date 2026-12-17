import { describe, expect, it, vi } from "vitest";
import { DEFAULT_QUICK_SETTINGS, QUICK_TOOLS } from "../../src/core/m8-types";
import type { QuickSettingsX } from "../../src/core/quick-types";
import { createQuickService, type QuickDeps } from "../../src/main/quick/service";
import { buildTermPlan } from "../../src/main/quick/terminal";
import { win32 } from "node:path";

const ALL = { ...DEFAULT_QUICK_SETTINGS, enabled: [...QUICK_TOOLS], shotDir: "" } satisfies QuickSettingsX;
const NONE: QuickSettingsX = { ...DEFAULT_QUICK_SETTINGS, shotDir: "" };
const NOW = new Date(2026, 6, 1, 12, 0, 0).getTime();

function fake(over: Partial<QuickDeps> = {}) {
  const files = new Map<string, Buffer>();
  const dirs = new Set<string>(["C:\\Users\\a", "C:\\work\\repo1", "C:\\work\\repo2"]);
  const clip: string[] = [];
  const skipped: string[] = [];
  const spawned: unknown[] = [];
  const deps: QuickDeps = {
    now: () => NOW,
    platform: "win32",
    localZone: () => "Asia/Ho_Chi_Minh",
    homeDir: () => "C:\\Users\\a",
    picturesDir: () => "C:\\Users\\a\\Pictures",
    convert: (q) => (q === "5 km" ? { ok: true, text: "5 km = 3.107 mi" } : null),
    recentRepos: () => [{ name: "repo1", dir: "C:\\work\\repo1" }, { name: "repo2", dir: "C:\\work\\repo2" }],
    clipboardWrite: (t) => { clip.push(t); },
    skipClipHistory: (t) => { skipped.push(t); },
    isDir: (p) => dirs.has(p),
    exists: (p) => files.has(p),
    mkdirp: (p) => { dirs.add(p); },
    writeFile: (p, d) => { files.set(p, d); },
    join: win32.join,
    grab: async () => ({ png: Buffer.from([1, 2, 3]), width: 1920, height: 1080 }),
    hasWt: async () => true,
    spawnTerm: (plan) => { spawned.push(plan); return { ok: true }; },
    chooseDir: async () => "D:\\Shots",
    ...over,
  };
  return { deps, files, dirs, clip, skipped, spawned };
}

describe("run: cổng chung", () => {
  it("id lạ bị từ chối (whitelist)", async () => {
    const { deps } = fake();
    const svc = createQuickService(deps);
    for (const bad of ["rm -rf", "", 5, null, undefined, {}, "__proto__", "constructor", "Terminal"]) {
      const r = await svc.run(ALL, bad);
      expect(r, String(bad)).toMatchObject({ ok: false, code: "bad-id", action: { kind: "none" } });
    }
  });
  it("công cụ chưa bật không chạy (mặc định không bật gì)", async () => {
    const { deps, spawned } = fake();
    const svc = createQuickService(deps);
    expect(await svc.run(NONE, "terminal")).toMatchObject({ ok: false, code: "disabled" });
    expect(spawned).toHaveLength(0);
  });
  it("công cụ không dùng được trả lý do: units khi chưa nối bộ đổi", async () => {
    const { deps } = fake({ convert: undefined });
    const svc = createQuickService(deps);
    expect(await svc.run(ALL, "units")).toMatchObject({ ok: false, code: "unavailable", message: "Chưa nối bộ đổi đơn vị" });
    expect(svc.list(ALL).find((t) => t.id === "units")).toMatchObject({ available: false, reason: "Chưa nối bộ đổi đơn vị" });
  });
});

describe("run: lối tắt mở tab và giao diện", () => {
  it("today/prep/flashcards/due → openTab", async () => {
    const svc = createQuickService(fake().deps);
    expect(await svc.run(ALL, "today")).toEqual({ ok: true, action: { kind: "openTab", tab: "today" }, message: "" });
    expect((await svc.run(ALL, "prep")).action).toEqual({ kind: "openTab", tab: "calendar" });
    expect((await svc.run(ALL, "flashcards")).action).toEqual({ kind: "openTab", tab: "study" });
    expect((await svc.run(ALL, "due")).action).toEqual({ kind: "openTab", tab: "study" });
  });
  it("công cụ có giao diện riêng → ui", async () => {
    const svc = createQuickService(fake().deps);
    for (const t of ["eyedropper", "clocks", "units", "screenshot"] as const) expect((await svc.run(ALL, t)).action).toEqual({ kind: "ui", tool: t });
  });
});

describe("run: terminal và repo", () => {
  it("terminal mặc định mở ở repo gần nhất; không có thì thư mục người dùng", async () => {
    const a = fake();
    expect(await createQuickService(a.deps).run(ALL, "terminal")).toMatchObject({ ok: true, action: { kind: "spawned", dir: "C:\\work\\repo1", shell: "wt" } });
    expect(a.spawned[0]).toMatchObject({ file: "wt.exe", args: ["-d", "C:\\work\\repo1"] });
    const b = fake({ recentRepos: undefined });
    expect((await createQuickService(b.deps).run(ALL, "terminal")).action).toMatchObject({ dir: "C:\\Users\\a" });
  });
  it("không có wt → PowerShell; thư mục có ';' cũng vậy", async () => {
    const a = fake({ hasWt: async () => false });
    expect((await createQuickService(a.deps).run(ALL, "terminal")).action).toMatchObject({ shell: "powershell" });
    expect(buildTermPlan("C:\\a;b", true)?.shell).toBe("powershell");
    expect(buildTermPlan("C:\\a", true, "linux")).toBeNull();
  });
  it("terminal: dir tương đối/không tồn tại bị từ chối, không spawn", async () => {
    const a = fake();
    const svc = createQuickService(a.deps);
    expect(await svc.run(ALL, "terminal", { dir: "relative\\x" })).toMatchObject({ ok: false, code: "bad-args" });
    expect(await svc.run(ALL, "terminal", { dir: "C:\\nope" })).toMatchObject({ ok: false, code: "no-dir" });
    expect(await svc.run(ALL, "terminal", { dir: { a: 1 } })).toMatchObject({ ok: false, code: "bad-args" });
    expect(a.spawned).toHaveLength(0);
  });
  it("spawn lỗi → báo lỗi, không ném", async () => {
    const a = fake({ spawnTerm: () => ({ ok: false, error: "boom" }) });
    expect(await createQuickService(a.deps).run(ALL, "terminal")).toMatchObject({ ok: false, code: "spawn-failed", message: "boom" });
  });
  it("repo: liệt kê rồi chỉ nhận repo trong danh sách", async () => {
    const a = fake();
    const svc = createQuickService(a.deps);
    expect((await svc.run(ALL, "repo")).action).toMatchObject({ kind: "pickRepo", repos: [{ name: "repo1" }, { name: "repo2" }] });
    expect(await svc.run(ALL, "repo", { dir: "C:\\work\\repo2" })).toMatchObject({ ok: true, action: { kind: "spawned", dir: "C:\\work\\repo2" } });
    expect(await svc.run(ALL, "repo", { dir: "C:\\Windows" })).toMatchObject({ ok: false, code: "bad-args" });
    expect(a.spawned).toHaveLength(1);
  });
  it("repo: danh sách rỗng có thông điệp, repo đã xóa bị lọc", async () => {
    const a = fake({ recentRepos: () => [{ name: "gone", dir: "C:\\gone" }] });
    expect(await createQuickService(a.deps).run(ALL, "repo")).toMatchObject({ ok: true, action: { kind: "pickRepo", repos: [] } });
  });
});

describe("chọn màu", () => {
  it("ghi nhận, chép hex (qua skipClipHistory trước), giữ tối đa 10 màu gần đây", () => {
    const a = fake();
    const svc = createQuickService(a.deps);
    for (let i = 0; i < 12; i++) svc.pickColor(ALL, `#${String(i).padStart(2, "0")}0000`);
    const r = svc.pickColor(ALL, "#4080BF");
    expect(r).toMatchObject({ ok: true, copied: true, color: { hex: "#4080bf", rgb: "rgb(64, 128, 191)", hsl: "hsl(210, 50%, 50%)" } });
    expect(r.recent).toHaveLength(10);
    expect(r.recent[0]).toBe("#4080bf");
    expect(a.clip.at(-1)).toBe("#4080bf");
    expect(a.skipped.at(-1)).toBe("#4080bf");
  });
  it("không có skipClipHistory vẫn chép được", () => {
    const a = fake({ skipClipHistory: undefined });
    expect(createQuickService(a.deps).pickColor(ALL, "#fff")).toMatchObject({ ok: true, copied: true });
    expect(a.clip).toEqual(["#ffffff"]);
  });
  it("không có hex → chỉ trả danh sách; hex sai → lỗi; tắt công cụ → từ chối", () => {
    const a = fake();
    const svc = createQuickService(a.deps);
    svc.pickColor(ALL, "#112233");
    expect(svc.pickColor(ALL)).toEqual({ ok: true, recent: ["#112233"] });
    expect(svc.pickColor(ALL, "javascript:1")).toMatchObject({ ok: false, code: "bad-args" });
    expect(svc.pickColor(ALL, 42)).toMatchObject({ ok: false, code: "bad-args" });
    expect(svc.pickColor(NONE, "#112233")).toMatchObject({ ok: false, code: "disabled" });
    expect(a.clip).toEqual(["#112233"]);
  });
  it("lỗi clipboard không làm hỏng việc ghi nhận màu", () => {
    const a = fake({ clipboardWrite: () => { throw new Error("busy"); } });
    expect(createQuickService(a.deps).pickColor(ALL, "#112233")).toMatchObject({ ok: true, copied: false });
  });
});

describe("đồng hồ", () => {
  it("tính từ QuickSettings.clocks, tách tên sai; tắt công cụ → rỗng", () => {
    const svc = createQuickService(fake().deps);
    const r = svc.clocks({ ...ALL, clocks: ["Asia/Tokyo", "UTC", "bad/zone"] });
    expect(r.ok).toBe(true);
    expect(r.clocks.map((c) => c.zone)).toEqual(["Asia/Tokyo", "UTC"]);
    expect(r.invalid).toEqual(["bad/zone"]);
    expect(r.clocks[0]).toMatchObject({ diffMin: 120 });
    expect(svc.clocks({ ...NONE, clocks: ["UTC"] })).toMatchObject({ ok: false, clocks: [] });
  });
});

describe("đổi đơn vị (phần tính do deps)", () => {
  it("chuyển cho deps.convert, không tự tính", async () => {
    const convert = vi.fn(async (q: string) => (q === "5 km" ? { ok: true, text: "5 km = 3.107 mi" } : null));
    const svc = createQuickService(fake({ convert }).deps);
    expect(await svc.convert(ALL, " 5 km ")).toEqual({ ok: true, text: "5 km = 3.107 mi" });
    expect(convert).toHaveBeenCalledWith("5 km");
    expect(await svc.convert(ALL, "blah")).toMatchObject({ ok: false });
  });
  it("tham số xấu / chưa bật / deps ném lỗi", async () => {
    const svc = createQuickService(fake({ convert: () => { throw new Error("x"); } }).deps);
    expect(await svc.convert(ALL, "")).toMatchObject({ ok: false });
    expect(await svc.convert(ALL, "a".repeat(600))).toMatchObject({ ok: false });
    expect(await svc.convert(ALL, 5)).toMatchObject({ ok: false });
    expect(await svc.convert(NONE, "5 km")).toMatchObject({ ok: false });
    expect(await svc.convert(ALL, "5 km")).toEqual({ ok: false, error: "x" });
  });
});

describe("chụp màn hình", () => {
  it("lưu PNG vào Pictures\\AgentIsland mặc định, tên theo giờ, trả đường dẫn", async () => {
    const a = fake();
    const r = await createQuickService(a.deps).capture(ALL);
    expect(r).toMatchObject({ ok: true, path: "C:\\Users\\a\\Pictures\\AgentIsland\\AgentIsland-2026-07-01_12-00-00.png", width: 1920, height: 1080 });
    expect(a.files.get(r.path!)).toEqual(Buffer.from([1, 2, 3]));
    expect(a.dirs.has("C:\\Users\\a\\Pictures\\AgentIsland")).toBe(true);
  });
  it("dùng shotDir trong cài đặt, ưu tiên opts.dir; hai lần cùng giây không ghi đè", async () => {
    const a = fake();
    const svc = createQuickService(a.deps);
    const r1 = await svc.capture({ ...ALL, shotDir: "D:\\Mine" });
    const r2 = await svc.capture({ ...ALL, shotDir: "D:\\Mine" });
    expect(r1.path).toBe("D:\\Mine\\AgentIsland-2026-07-01_12-00-00.png");
    expect(r2.path).toBe("D:\\Mine\\AgentIsland-2026-07-01_12-00-00-2.png");
    expect((await svc.capture(ALL, { dir: "E:\\Other" })).path?.startsWith("E:\\Other\\")).toBe(true);
    expect(a.files.size).toBe(3);
  });
  it("shotDir hỏng trong cài đặt → quay về mặc định", async () => {
    const a = fake();
    const r = await createQuickService(a.deps).capture({ ...ALL, shotDir: "relative" });
    expect(r.path?.startsWith("C:\\Users\\a\\Pictures\\AgentIsland\\")).toBe(true);
  });
  it("từ chối khi chưa bật, thư mục tương đối, màn hình lạ; không chụp, không ghi", async () => {
    const a = fake();
    const grab = vi.spyOn(a.deps, "grab");
    const svc = createQuickService(a.deps);
    expect(await svc.capture(NONE)).toMatchObject({ ok: false, code: "disabled" });
    expect(await svc.capture(ALL, { dir: "..\\..\\x" })).toMatchObject({ ok: false, code: "bad-args" });
    expect(await svc.capture(ALL, { dir: 5 })).toMatchObject({ ok: false, code: "bad-args" });
    expect(await svc.capture(ALL, { display: "all" })).toMatchObject({ ok: false, code: "bad-args" });
    expect(grab).not.toHaveBeenCalled();
    expect(a.files.size).toBe(0);
  });
  it("chuyển display/region xuống deps.grab; chụp lỗi/ghi lỗi → báo lỗi, không ném", async () => {
    const grab = vi.fn(async () => ({ png: Buffer.from([9]), width: 10, height: 5 }));
    const a = fake({ grab });
    await createQuickService(a.deps).capture(ALL, { display: "primary", region: { x: 1, y: 2, width: 3, height: 4 } });
    expect(grab).toHaveBeenCalledWith({ display: "primary", region: { x: 1, y: 2, width: 3, height: 4 } });
    expect(await createQuickService(fake({ grab: async () => null }).deps).capture(ALL)).toMatchObject({ ok: false, code: "capture-failed" });
    expect(await createQuickService(fake({ grab: async () => { throw new Error("gpu"); } }).deps).capture(ALL)).toMatchObject({ ok: false, code: "capture-failed" });
    expect(await createQuickService(fake({ writeFile: () => { throw new Error("EACCES"); } }).deps).capture(ALL)).toMatchObject({ ok: false, code: "write-failed" });
  });
  it("chọn thư mục lưu: hộp thoại trả thư mục tuyệt đối; hủy → cancelled", async () => {
    expect(await createQuickService(fake().deps).run(ALL, "screenshot", { chooseDir: true })).toEqual({ ok: true, action: { kind: "dir", dir: "D:\\Shots" }, message: "" });
    expect(await createQuickService(fake({ chooseDir: async () => null }).deps).run(ALL, "screenshot", { chooseDir: true })).toMatchObject({ ok: false, code: "cancelled" });
  });
});
