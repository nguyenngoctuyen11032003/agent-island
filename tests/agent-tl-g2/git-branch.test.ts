import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseGitHead } from "../../src/core/git-head";
import { createBranchCache, readBranch } from "../../src/main/app/git-branch";

const root = mkdtempSync(join(tmpdir(), "ai-branch-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const w = (p: string, text: string) => { mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, text); };

describe("G2-8 nhánh git: phân tích HEAD (thuần)", () => {
  it("nhánh thường, nhánh có dấu gạch chéo, detached, rác", () => {
    expect(parseGitHead("ref: refs/heads/main\n")).toBe("main");
    expect(parseGitHead("ref: refs/heads/feat/g2-quan-ly\r\n")).toBe("feat/g2-quan-ly");
    expect(parseGitHead("0123456789abcdef0123456789abcdef01234567\n")).toBe("@0123456");
    expect(parseGitHead("ref: refs/remotes/origin/x")).toBeUndefined();
    expect(parseGitHead("")).toBeUndefined();
    expect(parseGitHead("<script>")).toBeUndefined();
    expect(parseGitHead("ref: refs/heads/" + "a".repeat(500))).toBeUndefined();
  });
});

describe("G2-8 nhánh git: đọc từ thư mục làm việc", () => {
  it("tìm .git ở thư mục cha (cwd là thư mục con của repo)", async () => {
    w(join(root, "r1", ".git", "HEAD"), "ref: refs/heads/dev\n");
    mkdirSync(join(root, "r1", "src", "deep"), { recursive: true });
    expect(await readBranch(join(root, "r1", "src", "deep"))).toBe("dev");
  });
  it("worktree: .git là TỆP 'gitdir: …'", async () => {
    w(join(root, "main-repo", ".git", "worktrees", "wt", "HEAD"), "ref: refs/heads/feat/wt\n");
    w(join(root, "wt", ".git"), `gitdir: ${join(root, "main-repo", ".git", "worktrees", "wt").replace(/\\/g, "/")}\n`);
    expect(await readBranch(join(root, "wt"))).toBe("feat/wt");
  });
  it("không phải repo / thư mục không tồn tại / chuỗi rỗng → undefined, không ném lỗi", async () => {
    mkdirSync(join(root, "plain"), { recursive: true });
    expect(await readBranch(join(root, "plain"))).toBeUndefined();
    expect(await readBranch(join(root, "khong-co"))).toBeUndefined();
    expect(await readBranch("")).toBeUndefined();
  });
});

describe("G2-8 bộ nhớ đệm: không chặn tiến trình chính", () => {
  it("peek() trả ngay từ bộ nhớ (lần đầu undefined), nạp nền rồi báo đổi; trong hạn không đọc lại", async () => {
    w(join(root, "r2", ".git", "HEAD"), "ref: refs/heads/one\n");
    let reads = 0, changed = 0;
    const c = createBranchCache({ ttlMs: 60_000, read: async (cwd) => { reads++; return readBranch(cwd); }, onChange: () => { changed++; } });
    expect(c.peek(join(root, "r2"))).toBeUndefined();
    await c.idle();
    expect(c.peek(join(root, "r2"))).toBe("one");
    expect(changed).toBe(1);
    c.peek(join(root, "r2")); c.peek(join(root, "r2"));
    await c.idle();
    expect(reads).toBe(1);
  });
  it("hết hạn thì đọc lại và báo khi nhánh đổi; nhiều lời gọi đồng thời chỉ một lần đọc", async () => {
    w(join(root, "r3", ".git", "HEAD"), "ref: refs/heads/a\n");
    let t = 0, reads = 0, changed = 0;
    const c = createBranchCache({ ttlMs: 1000, now: () => t, read: async (cwd) => { reads++; return readBranch(cwd); }, onChange: () => { changed++; } });
    c.peek(join(root, "r3")); c.peek(join(root, "r3")); c.peek(join(root, "r3"));
    await c.idle();
    expect(reads).toBe(1);
    w(join(root, "r3", ".git", "HEAD"), "ref: refs/heads/b\n");
    t = 5000;
    expect(c.peek(join(root, "r3"))).toBe("a"); // vẫn trả bản cũ ngay, nạp lại nền
    await c.idle();
    expect(c.peek(join(root, "r3"))).toBe("b");
    expect(changed).toBe(2);
  });
  it("giới hạn số mục (không phình RAM)", async () => {
    const c = createBranchCache({ ttlMs: 1000, max: 5, read: async () => "x", onChange: () => {} });
    for (let i = 0; i < 20; i++) c.peek(`/p${i}`);
    await c.idle();
    expect(c.size).toBeLessThanOrEqual(5);
  });
});
