import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findBinary, type FindDeps } from "../../src/main/providers/binary";
import { buildModelList, DEFAULT_MODELS, parseCodexCache } from "../../src/main/providers/models";
import assistant, { ASSISTANT_DEFAULTS } from "../../src/main/settings-fragments/assistant";

function fakeFs(files: string[], where: Record<string, string[]> = {}, over: Partial<FindDeps> = {}): FindDeps {
  const set = new Set(files.map((f) => f.toLowerCase()));
  return {
    platform: "win32", arch: "x64", home: "C:\\Users\\u",
    env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", ProgramFiles: "C:\\Program Files" },
    exists: (p) => set.has(p.toLowerCase()), realpath: (p) => p, where: async (n) => where[n] ?? [], ...over,
  };
}
const NPM = "C:\\Users\\u\\AppData\\Roaming\\npm";
const CODEX_EXE = join(NPM, "node_modules", "@openai", "codex", "node_modules", "@openai", "codex-win32-x64", "vendor", "x86_64-pc-windows-msvc", "bin", "codex.exe");
const CODEX_ROOT = join(NPM, "node_modules", "@openai", "codex");

describe("findBinary", () => {
  it("PATH trả .exe → dùng luôn", async () => {
    const exe = "C:\\Users\\u\\.local\\bin\\claude.exe";
    expect(await findBinary("claude", "", fakeFs([exe], { claude: [exe] }))).toEqual({ exe, via: "path" });
  });
  it("PATH chỉ có shim npm (codex / codex.cmd) → giải thành codex.exe + env như codex.js", async () => {
    const r = await findBinary("codex", "", fakeFs([join(NPM, "codex"), join(NPM, "codex.cmd"), CODEX_ROOT, CODEX_EXE], { codex: [join(NPM, "codex"), join(NPM, "codex.cmd")] }));
    expect(r).toEqual({ exe: CODEX_EXE, via: "npm", env: { CODEX_MANAGED_BY_NPM: "1", CODEX_MANAGED_PACKAGE_ROOT: CODEX_ROOT } });
  });
  it("không có trên PATH → npm global → WindowsApps", async () => {
    expect((await findBinary("codex", "", fakeFs([CODEX_ROOT, CODEX_EXE])))?.exe).toBe(CODEX_EXE);
    const wa = "C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps\\claude.exe";
    expect(await findBinary("claude", "", fakeFs([wa]))).toEqual({ exe: wa, via: "windowsapps" });
  });
  it("arm64 dùng gói/bộ ba arm64", async () => {
    const exe = join(CODEX_ROOT, "node_modules", "@openai", "codex-win32-arm64", "vendor", "aarch64-pc-windows-msvc", "bin", "codex.exe");
    expect((await findBinary("codex", "", fakeFs([CODEX_ROOT, exe], {}, { arch: "arm64" })))?.exe).toBe(exe);
  });
  it("đường dẫn tùy chỉnh: đúng → dùng; sai → null (không âm thầm dùng bản khác); .bat/.ps1 lạ bị từ chối", async () => {
    const custom = "D:\\tools\\claude.exe";
    const pathExe = "C:\\Users\\u\\.local\\bin\\claude.exe";
    expect(await findBinary("claude", custom, fakeFs([custom, pathExe], { claude: [pathExe] }))).toEqual({ exe: custom, via: "custom" });
    expect(await findBinary("claude", "D:\\nope\\claude.exe", fakeFs([pathExe], { claude: [pathExe] }))).toBeNull();
    expect(await findBinary("claude", "D:\\evil.bat", fakeFs(["D:\\evil.bat"]))).toBeNull();
  });
  it("không tìm thấy gì → null", async () => {
    expect(await findBinary("codex", "", fakeFs([]))).toBeNull();
  });
  it("macOS/Linux: which → dùng thẳng", async () => {
    expect(await findBinary("claude", "", fakeFs(["/usr/local/bin/claude"], { claude: ["/usr/local/bin/claude"] }, { platform: "darwin" }))).toEqual({ exe: "/usr/local/bin/claude", via: "path" });
  });
});

describe("models", () => {
  const cache = { models: [
    { slug: "gpt-b", display_name: "GPT B", visibility: "list", priority: 2, supported_reasoning_levels: [{ effort: "low" }, { effort: "xhigh" }], context_window: 272000 },
    { slug: "gpt-hidden", visibility: "hide", priority: 1 },
    { slug: "gpt-a", display_name: "GPT A", description: "Nhanh", visibility: "list", priority: 1 },
    { slug: "bad id; rm -rf", visibility: "list", priority: 0 },
  ] };
  it("parseCodexCache: chỉ model 'list', sắp theo priority, bỏ id độc hại, giữ mức effort", () => {
    expect(parseCodexCache(cache).map((m) => m.id)).toEqual(["gpt-a", "gpt-b"]);
    expect(parseCodexCache(cache)[1]).toMatchObject({ efforts: ["low", "xhigh"], contextWindow: 272000 });
    expect(parseCodexCache(null)).toEqual([]);
    expect(parseCodexCache({ models: "x" })).toEqual([]);
  });
  it("buildModelList: mục mặc định đứng đầu; effort hợp đồng là giao với low/medium/high, effortLevels giữ đủ", () => {
    const l = buildModelList("claude", DEFAULT_MODELS.claude, undefined, []);
    expect(l[0]).toMatchObject({ id: "", isDefault: true, provider: "claude" });
    expect(l.map((m) => m.id)).toEqual(["", "fable", "opus", "sonnet", "haiku"]);
    expect(l[2]).toMatchObject({ efforts: ["low", "medium", "high"], effortLevels: ["low", "medium", "high", "xhigh", "max"] });
  });
  it("ghi đè thay danh sách cơ sở; model tự thêm đánh dấu custom, không trùng", () => {
    const l = buildModelList("codex", parseCodexCache(cache), [{ id: "gpt-x", label: "X" }], [{ id: "gpt-x" }, { id: "my-model" }]);
    expect(l.map((m) => [m.id, !!m.custom])).toEqual([["", false], ["gpt-x", false], ["my-model", true]]);
  });
});

describe("settings fragment assistant", () => {
  it("mặc định khi trống / hỏng", () => {
    expect(assistant.validate(undefined, ASSISTANT_DEFAULTS)).toEqual(ASSISTANT_DEFAULTS);
    expect(assistant.validate("rác", ASSISTANT_DEFAULTS)).toEqual(ASSISTANT_DEFAULTS);
  });
  it("lọc giá trị sai: provider lạ, model id độc hại, timeout ngoài khoảng, đường dẫn tương đối/có nháy", () => {
    const v = assistant.validate({
      provider: "gpt", models: { claude: "opus", codex: "a b; c" }, effort: "XHIGH!", timeoutSec: 5,
      claudePath: "..\\claude.exe", codexPath: "C:\\x\\\"codex.exe",
    }, ASSISTANT_DEFAULTS);
    expect(v).toMatchObject({ provider: "claude", models: { claude: "opus", codex: "" }, effort: "", timeoutSec: 30, claudePath: "", codexPath: "" });
  });
  it("model tự thêm + ghi đè được kiểm tra từng mục", () => {
    const v = assistant.validate({
      customModels: [{ provider: "codex", id: "gpt-z", label: "Z", tier: "fast", efforts: ["low", "BAD"] }, { provider: "x", id: "q" }, { provider: "claude", id: "" }],
      modelOverrides: { claude: [{ id: "opus" }, { id: "$(evil)" }], codex: "x" },
    }, ASSISTANT_DEFAULTS);
    expect(v.customModels).toEqual([{ provider: "codex", id: "gpt-z", label: "Z", tier: "fast", efforts: ["low"] }]);
    expect(v.modelOverrides).toEqual({ claude: [{ id: "opus" }] });
  });
  it("vá một phần giữ nguyên phần khác (fallback = giá trị đang dùng)", () => {
    const cur = { ...ASSISTANT_DEFAULTS, provider: "codex" as const, timeoutSec: 600 };
    expect(assistant.validate({ ...cur, effort: "high" }, cur)).toMatchObject({ provider: "codex", timeoutSec: 600, effort: "high" });
  });
});
