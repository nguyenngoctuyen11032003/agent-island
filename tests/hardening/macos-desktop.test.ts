import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appFor } from "../../src/platform/macos";
import { desktopCacheSize, readDesktopSessions } from "../../src/adapters/desktop";

describe("macOS: nhận diện ứng dụng cha theo `ps -o comm=` (chưa kiểm chứng trên Mac thật)", () => {
  it.each([
    ["/Applications/iTerm.app/Contents/MacOS/iTerm2", "iTerm"],
    ["/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal", "Terminal"],
    ["/Applications/Visual Studio Code.app/Contents/MacOS/Electron", "Visual Studio Code"],
    ["/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper", "Visual Studio Code"],
    ["/Applications/Cursor.app/Contents/MacOS/Cursor", "Cursor"],
    ["/Applications/Warp.app/Contents/MacOS/stable", "Warp"],
    ["/Applications/Ghostty.app/Contents/MacOS/ghostty", "Ghostty"],
    ["/Applications/Claude.app/Contents/MacOS/Claude", "Claude"],
  ])("%s -> %s", (comm, app) => {
    expect(appFor(comm)).toBe(app);
  });
  it("tiến trình shell/node không phải ứng dụng", () => {
    for (const c of ["-zsh", "/bin/zsh", "node", "/usr/local/bin/claude", "login"]) expect(appFor(c)).toBeNull();
  });
});

describe("desktop: bộ nhớ đệm không phình", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-desk-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("file phiên bị xóa/hết hạn thì bỏ khỏi cache", () => {
    const org = join(dir, "acct", "org");
    mkdirSync(org, { recursive: true });
    for (let i = 0; i < 5; i++) writeFileSync(join(org, `local_${i}.json`), JSON.stringify({ cliSessionId: `s${i}`, cwd: "C:\\x", title: "t", lastActivityAt: 1 }));
    expect(readDesktopSessions(24 * 3600_000, Date.now(), [dir])).toHaveLength(5);
    for (let i = 0; i < 4; i++) rmSync(join(org, `local_${i}.json`));
    expect(readDesktopSessions(24 * 3600_000, Date.now(), [dir]).map((d) => d.cliSessionId)).toEqual(["s4"]);
    expect(desktopCacheSize()).toBe(1);
  });
});
