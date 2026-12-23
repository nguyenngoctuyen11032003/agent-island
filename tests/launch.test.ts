import { describe, expect, it } from "vitest";
import { buildLaunch, launchFolder, validTask } from "../src/main/launch";

describe("launch", () => {
  it("tác vụ đi qua biến môi trường, không bao giờ nằm trong dòng lệnh", () => {
    const evil = 'fix "x"; rm -rf / & $(calc) `id`';
    const plan = buildLaunch("claude", evil, "C:\\p", "win32")!;
    expect(plan.env.AGENT_ISLAND_TASK).toBe(evil);
    expect(plan.args.join(" ")).not.toContain("rm -rf");
    expect(plan.args.join(" ")).not.toContain("calc");
    expect(plan.args[plan.args.length - 1]).toMatch(/; & claude \$t$/);
  });
  it("từ chối agent lạ, tác vụ xấu, nền tảng chưa hỗ trợ", () => {
    expect(buildLaunch("rm" as never, "x", "C:\\", "win32")).toBeNull();
    expect(buildLaunch("claude", "  ", "C:\\", "win32")).toBeNull();
    expect(buildLaunch("claude", "--dangerously-skip-permissions", "C:\\", "win32")).toBeNull();
    expect(buildLaunch("claude", "x", "/", "linux")).toBeNull();
    expect(validTask("a".repeat(4001))).toBe(false);
  });
  it("thư mục: phiên gần nhất còn tồn tại của đúng agent, nếu không thì thư mục người dùng", () => {
    const cwd = process.cwd();
    expect(launchFolder([{ source: "cli", cwd: "Z:\\không-tồn-tại", lastEventAt: 9 }, { source: "cli", cwd, lastEventAt: 1 }], "claude")).toBe(cwd);
    expect(launchFolder([{ source: "cli", cwd, lastEventAt: 1 }], "codex")).not.toBe(cwd);
  });
});

import { resolveProject } from "../src/main/launch";
describe("resolveProject", () => {
  const cwd = process.cwd();
  const name = cwd.split(/[\\/]/).filter(Boolean).pop()!;
  it("khớp theo tên dự án hoặc tên thư mục, không phân biệt hoa thường; ưu tiên phiên gần nhất", () => {
    const s = [{ projectName: "Cũ", cwd, lastEventAt: 1 }, { projectName: name, cwd, lastEventAt: 5 }];
    expect(resolveProject(name.toUpperCase(), s)).toBe(cwd);
    expect(resolveProject("cũ", s)).toBe(cwd);
  });
  it("không khớp, rỗng, hoặc thư mục đã mất thì null; đường dẫn không bao giờ được dùng làm tên", () => {
    expect(resolveProject("khong-co", [{ projectName: "x", cwd, lastEventAt: 1 }])).toBeNull();
    expect(resolveProject("  ", [])).toBeNull();
    expect(resolveProject("x", [{ projectName: "x", cwd: "Z:\\không\\tồn\\tại", lastEventAt: 1 }])).toBeNull();
    expect(resolveProject(cwd, [{ projectName: "x", cwd, lastEventAt: 1 }])).toBeNull();
  });
});

import { launchAgent } from "../src/main/launch";
import { MAX_LAUNCH_FOLDERS, launchTargets, resolveLaunch, resumable, type FsProbe, type LaunchSource } from "../src/main/launch-targets";
import { folderOf, modelsFor, optionsOf, sanitizeTargets, sessionsFor, shortPath } from "../src/renderer/agents/launch-model";

const ID = "0a1b2c3d-1111-4222-8333-444455556666", ID2 = "0a1b2c3d-1111-4222-8333-444455557777";
const SHOP = "C:\\code\\shop", API = "C:\\code\\api";
const log = (cwd: string, id: string) => `C:\\u\\.claude\\projects\\${cwd.replace(/[^A-Za-z0-9]/g, "-")}\\${id}.jsonl`;
const ses = (o: Partial<LaunchSource> = {}): LaunchSource => { const cwd = o.cwd ?? SHOP, id = o.id ?? ID; return { id, cwd, projectName: "shop", source: "cli", state: "ended", lastEventAt: 10, transcriptPath: log(cwd, id), ...o }; };
const fs: FsProbe = { isDir: (p) => !/gone/.test(p), exists: (p) => !/missing/.test(p), home: () => "C:\\u" };
const targets = (list: LaunchSource[], picked: string[] = []) => launchTargets(list, { fs, picked });

const endsWith = (x: string) => new RegExp(`${x.replace(/[$&]/g, "\\$&")}$`);
describe("buildLaunch: model và phiên", () => {
  const cmd = (...a: Parameters<typeof buildLaunch>) => { const p = buildLaunch(...a)!; return p.args[p.args.length - 1]; };
  it("giá trị chỉ đi bằng biến môi trường, dòng lệnh là mẩu cố định", () => {
    const p = buildLaunch("claude", "sửa lỗi", SHOP, "win32", { model: "haiku", resume: { id: ID, fork: true } })!;
    expect(p.env).toEqual({ AGENT_ISLAND_TASK: "sửa lỗi", AGENT_ISLAND_MODEL: "haiku", AGENT_ISLAND_SESSION: ID });
    expect(p.args.at(-1)).toMatch(endsWith("; & claude --model $env:AGENT_ISLAND_MODEL --resume $env:AGENT_ISLAND_SESSION --fork-session $t"));
    expect(p.args.join(" ")).not.toMatch(/haiku|0a1b2c3d|sửa/);
  });
  it("Claude phiên đã đóng: resume thẳng; Codex: resume / fork là lệnh con", () => {
    expect(cmd("claude", "x", SHOP, "win32", { resume: { id: ID, fork: false } })).toMatch(endsWith("; & claude --resume $env:AGENT_ISLAND_SESSION $t"));
    expect(cmd("codex", "x", SHOP, "win32", { model: "gpt-x", resume: { id: ID, fork: false } })).toMatch(endsWith("; & codex resume --model $env:AGENT_ISLAND_MODEL $env:AGENT_ISLAND_SESSION $t"));
    expect(cmd("codex", "x", SHOP, "win32", { resume: { id: ID, fork: true } })).toMatch(endsWith("; & codex fork $env:AGENT_ISLAND_SESSION $t"));
  });
  it("model hoặc id sai dạng thì không có kế hoạch", () => {
    for (const model of ["--dangerously-skip-permissions", "a b", "x;calc", "$(calc)"]) expect(buildLaunch("claude", "x", SHOP, "win32", { model })).toBeNull();
    for (const id of ["--last", "x", `${ID} -y`]) expect(buildLaunch("claude", "x", SHOP, "win32", { resume: { id, fork: false } })).toBeNull();
  });
});

describe("danh sách thư mục và phiên do main dựng", () => {
  it("bỏ phiên từ xa, thư mục riêng của trợ lý, thư mục đã mất, agent khác; mỗi thư mục một dòng", () => {
    const t = targets([ses(), ses({ id: ID2, cwd: "c:\\code\\SHOP", lastEventAt: 20, transcriptPath: undefined }), ses({ cwd: "/home/a/x", envLabel: "WSL" }), ses({ cwd: "C:\\d\\assistant-cwd" }), ses({ cwd: "C:\\gone" }), ses({ cwd: API, agent: "gemini" as never })]);
    expect(t.folders).toHaveLength(1);
    expect(t.folders[0]!.last).toEqual({ claude: 20 });
  });
  it("giới hạn số thư mục; thư mục chọn bằng hộp thoại luôn có mặt", () => {
    const many = Array.from({ length: 20 }, (_, i) => ses({ cwd: `C:\\p\\d${i}`, lastEventAt: i }));
    const t = targets(many, ["D:\\moi"]);
    expect(t.folders.length).toBe(MAX_LAUNCH_FOLDERS + 1);
    expect(t.folders.some((f) => f.path === "D:\\moi" && f.picked)).toBe(true);
  });
  it("chỉ tiếp tục phiên không đang chạy, id UUID, bản ghi còn và đúng dự án; phiên còn mở thì tách nhánh", () => {
    const ok = (o: Partial<LaunchSource>) => resumable(ses(o), fs);
    expect(ok({})).toBe(true);
    for (const state of ["running", "waiting"] as const) expect(ok({ state })).toBe(false);
    expect(ok({ id: "proc-123" })).toBe(false);
    expect(ok({ transcriptPath: undefined })).toBe(false);
    expect(ok({ transcriptPath: "C:\\missing\\a.jsonl" })).toBe(false);
    expect(ok({ transcriptPath: log(API, ID) })).toBe(false);
    expect(ok({ source: "codex", transcriptPath: "C:\\u\\.codex\\sessions\\2026\\r.jsonl" })).toBe(true);
    expect(targets([ses({ state: "done" })]).sessions[0]!.fork).toBe(true);
    expect(targets([ses()]).sessions[0]!.fork).toBe(false);
  });
});

describe("main không tin lựa chọn của renderer", () => {
  const t = targets([ses(), ses({ id: ID2, cwd: API, lastEventAt: 5 })]);
  it("thư mục lạ, phiên lạ, phiên của agent hoặc thư mục khác đều bị từ chối", () => {
    expect(resolveLaunch("claude", { folder: "C:\\Windows" }, t)).toEqual({ ok: false, reason: "unknownFolder" });
    expect(resolveLaunch("claude", { sessionId: "x" }, t)).toEqual({ ok: false, reason: "badSession" });
    expect(resolveLaunch("codex", { sessionId: ID }, t)).toEqual({ ok: false, reason: "badSession" });
    expect(resolveLaunch("claude", { folder: API, sessionId: ID }, t)).toEqual({ ok: false, reason: "badSession" });
    expect(resolveLaunch("claude", { folder: "c:\\CODE\\shop\\", sessionId: ID }, t)).toEqual({ ok: true, folder: SHOP, resume: { id: ID, fork: false } });
    expect(resolveLaunch("claude", { folder: "C:\\u" }, t)).toEqual({ ok: true, folder: "C:\\u" });
  });
  it("launchAgent trả mã lỗi trước khi chạy bất cứ thứ gì", async () => {
    expect((await launchAgent("claude", "x", [], undefined, { model: "--x" }, () => t)).reason).toBe("badModel");
    expect((await launchAgent("claude", "x", [], undefined, { folder: "C:\\Windows" }, () => t)).reason).toBe("unknownFolder");
    expect((await launchAgent("claude", "x", [], undefined, { sessionId: ID.replace("0a", "0b") }, () => t)).reason).toBe("badSession");
  });
});

describe("mô hình thanh giao việc", () => {
  const t = targets([ses(), ses({ id: ID2, cwd: API, projectName: "api", lastEventAt: 50, source: "codex", transcriptPath: "C:\\u\\.codex\\r.jsonl" })]);
  const pick = { agent: "claude" as const, folder: "", session: "", model: "" };
  const models = [{ id: "", provider: "claude", label: "Mặc định" }, { id: "haiku", provider: "claude", label: "Haiku" }, { id: "gpt", provider: "codex", label: "GPT" }] as never;
  it("mặc định là nơi agent ĐÓ chạy gần nhất; chưa từng chạy thì thư mục cá nhân", () => {
    expect(folderOf(t, pick)).toMatchObject({ name: "shop", home: false });
    expect(folderOf(t, { ...pick, agent: "codex" })).toMatchObject({ name: "api" });
    expect(folderOf(targets([]), pick)).toEqual({ path: "C:\\u", name: "", home: true });
  });
  it("gửi đi đúng thứ đang hiện; phiên/model không thuộc agent hoặc thư mục hiện tại thì bỏ", () => {
    expect(optionsOf(t, { ...pick, session: ID, model: "haiku" }, models)).toEqual({ folder: SHOP, sessionId: ID, model: "haiku" });
    expect(optionsOf(t, { ...pick, folder: API, session: ID, model: "gpt" }, models)).toEqual({ folder: API });
    expect(sessionsFor(t, { ...pick, agent: "codex" }).map((s) => s.id)).toEqual([ID2]);
    expect(modelsFor(models, "claude").map((m) => m.id)).toEqual(["haiku"]);
  });
  it("dữ liệu IPC hỏng không làm vỡ; đường dẫn dài được rút gọn", () => {
    for (const x of [null, 1, {}, { folders: [], sessions: [] }]) expect(sanitizeTargets(x)).toBeNull();
    expect(shortPath("C:\\Users\\a\\code\\shop")).toBe("…\\code\\shop");
    expect(shortPath("C:\\code")).toBe("C:\\code");
  });
});
