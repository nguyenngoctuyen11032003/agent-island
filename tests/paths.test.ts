import { afterEach, describe, expect, it, vi } from "vitest";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// paths.ts tính hằng số lúc nạp module nên mỗi ca phải nạp lại.
async function load(env: string | undefined) {
  vi.resetModules();
  if (env === undefined) delete process.env.AGENT_ISLAND_HOME; else process.env.AGENT_ISLAND_HOME = env;
  return import("../src/main/paths");
}

describe("AGENT_ISLAND_HOME", () => {
  const old = process.env.AGENT_ISLAND_HOME;
  afterEach(() => { if (old === undefined) delete process.env.AGENT_ISLAND_HOME; else process.env.AGENT_ISLAND_HOME = old; vi.resetModules(); });

  it("không đặt: giữ nguyên ~/.agent-island (tương thích ngược)", async () => {
    const p = await load(undefined);
    expect(p.DATA_DIR).toBe(join(homedir(), ".agent-island"));
  });

  it("đặt: mọi tệp dữ liệu nằm dưới thư mục đó", async () => {
    const dir = resolve("some", "isolated", "home");
    const p = await load(dir);
    expect(p.DATA_DIR).toBe(dir);
    for (const f of [p.TOKEN_FILE, p.CONFIG_FILE, p.SPOOL_FILE, p.SESSIONS_FILE]) expect(f.startsWith(dir)).toBe(true);
  });

  it("chuỗi rỗng hoặc toàn khoảng trắng bị bỏ qua (không biến dữ liệu thành thư mục hiện hành)", async () => {
    for (const v of ["", "   "]) expect((await load(v)).DATA_DIR).toBe(join(homedir(), ".agent-island"));
  });

  it("đường dẫn tương đối bị từ chối: dùng thư mục mặc định, không đoán theo cwd", async () => {
    expect((await load("rel/dir")).DATA_DIR).toBe(join(homedir(), ".agent-island"));
  });

  it("--user-data-dir riêng mà quên AGENT_ISLAND_HOME: dữ liệu nằm TRONG hồ sơ đó, không đụng ~/.agent-island", async () => {
    const { dataDir } = await load(undefined);
    const ud = resolve("tmp", "ud"), home = resolve("h");
    expect(dataDir({}, ["electron", ".", `--user-data-dir=${ud}`])).toBe(join(ud, "agent-island-data"));
    expect(dataDir({ AGENT_ISLAND_HOME: home }, [`--user-data-dir=${ud}`])).toBe(home);
    expect(dataDir({}, ["electron", ".", "--user-data-dir=tuong/doi"])).toBe(join(homedir(), ".agent-island"));
  });

  it("test chạy bằng vitest không bao giờ mặc định vào dữ liệu thật của người dùng", () => {
    expect(old).toBeTruthy();
    expect(old).not.toBe(join(homedir(), ".agent-island"));
  });

  it("không đụng ~/.claude và ~/.codex", async () => {
    const p = await load(resolve("x"));
    expect(p.CLAUDE_SETTINGS.startsWith(resolve("x"))).toBe(false);
    expect(p.CODEX_HOOKS.startsWith(resolve("x"))).toBe(false);
  });
});
