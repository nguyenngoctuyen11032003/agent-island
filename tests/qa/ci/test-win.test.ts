import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { VITEST_SUBCOMMANDS, buildVitestArgs, exitCodeOf, normalizeDriveLetter, plan, repoRoot } from "../../../scripts/test-win.mjs";

const ROOT = resolve(__dirname, "..", "..", "..");
const SCRIPT = join(ROOT, "scripts", "test-win.mjs");
/** Môi trường sạch của vitest cha để vitest con không tưởng mình là worker. */
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^VITEST|^VITE_|^NODE_OPTIONS$/.test(k)));

describe("test-win: chuẩn hóa chữ ổ đĩa", () => {
  it("Windows: chữ ổ đĩa thường → hoa, dùng cả \\ lẫn /", () => {
    expect(normalizeDriveLetter("d:\\Code\\x", "win32")).toBe("D:\\Code\\x");
    expect(normalizeDriveLetter("d:/Code/x", "win32")).toBe("D:/Code/x");
    expect(normalizeDriveLetter("c:", "win32")).toBe("C:");
  });
  it("giữ nguyên khi đã hoa, UNC, đường dẫn tương đối, và trên Linux/macOS", () => {
    expect(normalizeDriveLetter("D:\\Code", "win32")).toBe("D:\\Code");
    expect(normalizeDriveLetter("\\\\server\\share\\x", "win32")).toBe("\\\\server\\share\\x");
    expect(normalizeDriveLetter("d\\Code", "win32")).toBe("d\\Code");
    expect(normalizeDriveLetter("dd:\\x", "win32")).toBe("dd:\\x");
    expect(normalizeDriveLetter("d:/code", "linux")).toBe("d:/code");
    expect(normalizeDriveLetter("/home/d:/x", "darwin")).toBe("/home/d:/x");
  });
  it("chỉ đổi chữ ổ đầu chuỗi, không đụng chỗ khác trong đường dẫn", () => {
    expect(normalizeDriveLetter("d:\\a\\e:\\b", "win32")).toBe("D:\\a\\e:\\b");
  });
  it("không phải chuỗi thì trả nguyên", () => {
    expect(normalizeDriveLetter(undefined as unknown as string, "win32")).toBeUndefined();
  });
});

describe("test-win: đối số vitest", () => {
  it("không đối số → `run` (không vào chế độ watch)", () => expect(buildVitestArgs([])).toEqual(["run"]));
  it("bộ lọc đường dẫn/cờ → thêm `run` phía trước, giữ nguyên thứ tự", () => {
    expect(buildVitestArgs(["tests/qa", "--testTimeout=120000"])).toEqual(["run", "tests/qa", "--testTimeout=120000"]);
    expect(buildVitestArgs(["--reporter=dot", "tests/a"])).toEqual(["run", "--reporter=dot", "tests/a"]);
  });
  it("lệnh con của vitest đứng đầu được giữ nguyên", () => {
    for (const c of VITEST_SUBCOMMANDS) expect(buildVitestArgs([c, "x"])).toEqual([c, "x"]);
  });
  it("--help/--version không bị chèn `run`", () => {
    expect(buildVitestArgs(["--version"])).toEqual(["--version"]);
    expect(buildVitestArgs(["-h"])).toEqual(["-h"]);
  });
  it("không sửa mảng đầu vào", () => {
    const a = ["x"]; buildVitestArgs(a); expect(a).toEqual(["x"]);
  });
});

describe("test-win: kế hoạch chạy", () => {
  it("cwd = gốc repo viết hoa ổ đĩa trên win32, lệnh = node + vitest.mjs của repo", () => {
    const p = plan(["tests/qa"], { scriptFile: "d:\\Proj\\scripts\\test-win.mjs", platform: "win32", execPath: "node.exe" });
    if (process.platform === "win32") {
      expect(p.cwd).toBe("D:\\Proj");
      expect(p.args[0]).toBe(join("D:\\Proj", "node_modules", "vitest", "vitest.mjs"));
    }
    expect(p.command).toBe("node.exe");
    expect(p.args.slice(1)).toEqual(["run", "tests/qa"]);
    expect(p.printOnly).toBe(false);
  });
  it("--print-plan là cờ của script, không chuyển cho vitest", () => {
    const p = plan(["--print-plan", "tests/x"]);
    expect(p.printOnly).toBe(true);
    expect(p.args).not.toContain("--print-plan");
    expect(p.args.slice(1)).toEqual(["run", "tests/x"]);
  });
  it("repoRoot trỏ về thư mục cha của scripts/", () => {
    expect(repoRoot(SCRIPT).toLowerCase()).toBe(ROOT.toLowerCase());
  });
});

describe("test-win: mã thoát", () => {
  it("lấy mã của vitest; tín hiệu → 1; lỗi khởi động → 2", () => {
    expect(exitCodeOf({ status: 0 })).toBe(0);
    expect(exitCodeOf({ status: 1 })).toBe(1);
    expect(exitCodeOf({ status: 130 })).toBe(130);
    expect(exitCodeOf({ status: null, signal: "SIGTERM" })).toBe(1);
    expect(exitCodeOf({ error: new Error("ENOENT"), status: null })).toBe(2);
  });
});

describe("test-win: chạy thật như một tiến trình con", () => {
  const run = (args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: "utf8", env: cleanEnv(), timeout: 90_000 });

  it("--print-plan in JSON hợp lệ và thoát 0 (chạy được trên mọi hệ điều hành)", () => {
    const r = run(["--print-plan", "tests/qa/ci"]);
    expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.args.slice(1)).toEqual(["run", "tests/qa/ci"]);
    if (process.platform === "win32") expect(j.cwd).toMatch(/^[A-Z]:/);
  });
  it("chuyển --version cho vitest và thoát 0", () => {
    const r = run(["--version"]);
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toMatch(/^vitest\/\d+\.\d+\.\d+/);
  });
  it("không có test khớp → mã thoát khác 0 được truyền ra đúng", () => {
    const r = run(["tests/qa/ci/khong-co-tep-nay-dau.test.ts"]);
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(1);
    expect(`${r.stdout}${r.stderr}`).toMatch(/No test files found/i);
  });
});
