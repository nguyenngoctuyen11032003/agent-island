import { describe, expect, it } from "vitest";
import { buildLaunch, launchFolder, validTask } from "../src/main/launch";

describe("launch", () => {
  it("tác vụ đi qua biến môi trường, không bao giờ nằm trong dòng lệnh", () => {
    const evil = 'fix "x"; rm -rf / & $(calc) `id`';
    const plan = buildLaunch("claude", evil, "C:\\p", "win32")!;
    expect(plan.env.AGENT_ISLAND_TASK).toBe(evil);
    expect(plan.args.join(" ")).not.toContain("rm -rf");
    expect(plan.args.join(" ")).not.toContain("calc");
    expect(plan.args[plan.args.length - 1]).toBe("& claude $env:AGENT_ISLAND_TASK");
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
