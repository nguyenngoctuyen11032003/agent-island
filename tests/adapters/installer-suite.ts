import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AdapterHooks, AdapterPaths } from "../../src/adapters/agent-adapter";
import { backupsOf, hookSrc, leftovers, mkdirp, readJson, tempHome, write } from "./fixtures";

export interface SuiteSpec {
  title: string;
  hooks: AdapterHooks;
  hookSourceName: string;
  installedName: string;
  /** Thư mục cấu hình của công cụ (phải có thì mới cài). */
  dir(p: AdapterPaths): string;
  /** File cấu hình bị ghi. */
  file(p: AdapterPaths): string;
  /** Nội dung của NGƯỜI DÙNG đã có sẵn trong file (hooks của họ + khóa khác) để kiểm giữ nguyên. */
  userFile: Record<string, unknown>;
  /** Mục của người dùng phải còn nguyên sau cài/gỡ: trả mảng đường dẫn khóa → giá trị. */
  userKeep(data: Record<string, unknown>): unknown;
  /** Sau khi gỡ, file chỉ có hook của mình: file bị xóa (true) hay còn lại (false). */
  deletedWhenOnlyOurs: boolean;
  /** Số sự kiện tối thiểu mà trình cài phải đăng ký. */
  minEvents: number;
}

/** Bộ kiểm trình cài chung cho các agent có cấu hình JSON. Mọi thứ trong thư mục tạm. */
export function installerSuite(s: SuiteSpec) {
  describe(`${s.title}: trình cài/gỡ (thư mục tạm)`, () => {
    let t: ReturnType<typeof tempHome>;
    beforeEach(() => { t = tempHome(`adp-${s.installedName}-`); });
    afterEach(() => t.cleanup());
    const opts = (extra: Record<string, unknown> = {}) => ({ paths: t.paths, permissions: false, platform: "win32" as const, hookSource: hookSrc(s.hookSourceName), hasNode: () => true, ...extra });
    const installed = () => join(t.paths.dataDir, s.installedName);

    it("công cụ chưa cài (không có thư mục cấu hình) → lỗi rõ ràng, không tạo gì", () => {
      expect(() => s.hooks.install(opts())).toThrow(/Không thấy thư mục/);
      expect(existsSync(s.dir(t.paths))).toBe(false);
      expect(existsSync(t.paths.dataDir)).toBe(false);
      expect(s.hooks.state(t.paths)).toEqual({ installed: false, permissions: false });
    });

    it("cài lần đầu: tạo cấu hình, chép hook vào dataDir (không đụng thư mục thật), không sao lưu; cài lại là no-op", () => {
      mkdirp(s.dir(t.paths));
      const r = s.hooks.install(opts());
      expect(r).toMatchObject({ changed: true, backup: null });
      expect(readFileSync(installed(), "utf8")).toBe(readFileSync(hookSrc(s.hookSourceName), "utf8"));
      const raw = readFileSync(s.file(t.paths), "utf8");
      expect(raw).toContain("agent-island");
      expect(raw).toContain(installed().replace(/\\/g, "\\\\")); // lệnh trỏ tới bản chép
      expect(Object.keys(readJson(s.file(t.paths)).hooks).length).toBeGreaterThanOrEqual(s.minEvents);
      expect(s.hooks.state(t.paths, "win32")).toMatchObject({ installed: true });
      const again = s.hooks.install(opts());
      expect(again).toMatchObject({ changed: false, backup: null });
      expect(readFileSync(s.file(t.paths), "utf8")).toBe(raw);
      expect(leftovers(dirname(s.file(t.paths)))).toEqual([]);
    });

    it("giữ nguyên hook/khóa của người dùng, sao lưu bản gốc; gỡ chỉ bỏ phần của Agent Island", () => {
      mkdirp(s.dir(t.paths));
      const original = JSON.stringify(s.userFile, null, 2) + "\n";
      write(s.file(t.paths), original);
      const r = s.hooks.install(opts());
      expect(r.changed).toBe(true);
      expect(r.backup).toBeTruthy();
      expect(readFileSync(r.backup!, "utf8")).toBe(original);
      expect(backupsOf(dirname(s.file(t.paths)))).toHaveLength(1);
      const after = readJson(s.file(t.paths));
      expect(s.userKeep(after)).toEqual(s.userKeep(s.userFile));
      for (const k of Object.keys(s.userFile)) expect(after[k], k).toBeDefined();

      const u = s.hooks.uninstall(t.paths);
      expect(u.changed).toBe(true);
      expect(u.backup).toBeTruthy();
      expect(readJson(s.file(t.paths))).toEqual(s.userFile); // sạch: đúng như ban đầu
      expect(JSON.stringify(readJson(s.file(t.paths)))).not.toContain("agent-island");
      expect(s.hooks.state(t.paths)).toMatchObject({ installed: false });
      expect(s.hooks.uninstall(t.paths)).toEqual({ changed: false, backup: null }); // gỡ lần hai: không đổi
    });

    it("chỉ có hook của mình → gỡ xong " + (s.deletedWhenOnlyOurs ? "xóa hẳn file (có sao lưu)" : "file còn nhưng sạch"), () => {
      mkdirp(s.dir(t.paths));
      s.hooks.install(opts());
      const u = s.hooks.uninstall(t.paths);
      expect(u.changed).toBe(true);
      expect(u.backup).toBeTruthy();
      if (s.deletedWhenOnlyOurs) expect(existsSync(s.file(t.paths))).toBe(false);
      else expect(JSON.stringify(readJson(s.file(t.paths)))).not.toContain("agent-island");
    });

    it("chịu BOM UTF-8 ở đầu file", () => {
      mkdirp(s.dir(t.paths));
      write(s.file(t.paths), "\uFEFF" + JSON.stringify(s.userFile));
      expect(s.hooks.state(t.paths)).toMatchObject({ installed: false });
      expect(s.hooks.install(opts()).changed).toBe(true);
      const after = readJson(s.file(t.paths));
      expect(s.userKeep(after)).toEqual(s.userKeep(s.userFile));
      expect(s.hooks.uninstall(t.paths).changed).toBe(true);
    });

    it("JSON hỏng → lỗi rõ, file KHÔNG bị đụng, không chép hook, không để file tạm", () => {
      mkdirp(s.dir(t.paths));
      write(s.file(t.paths), '{ "hooks": { oops');
      expect(() => s.hooks.install(opts())).toThrow(/không phải JSON hợp lệ/);
      expect(readFileSync(s.file(t.paths), "utf8")).toBe('{ "hooks": { oops');
      expect(existsSync(installed())).toBe(false);
      expect(backupsOf(dirname(s.file(t.paths)))).toEqual([]);
      expect(leftovers(dirname(s.file(t.paths)))).toEqual([]);
      expect(s.hooks.state(t.paths).error).toMatch(/không phải JSON hợp lệ/);
      expect(() => s.hooks.uninstall(t.paths)).toThrow();
    });

    it("cấu trúc lạ (\"hooks\" là mảng / sự kiện không phải mảng / gốc không phải object) → lỗi, không sửa", () => {
      mkdirp(s.dir(t.paths));
      for (const bad of ['{"hooks":[]}', '{"hooks":{"X":"y"}}', "[1,2]", '"x"']) {
        write(s.file(t.paths), bad);
        expect(() => s.hooks.install(opts()), bad).toThrow(/Không tự sửa/);
        expect(readFileSync(s.file(t.paths), "utf8")).toBe(bad);
      }
    });

    it("file rỗng/chỉ khoảng trắng được coi như {}", () => {
      mkdirp(s.dir(t.paths));
      write(s.file(t.paths), "  \n");
      expect(s.hooks.install(opts()).changed).toBe(true);
      expect(s.hooks.state(t.paths, "win32").installed).toBe(true);
    });

    it("không ghi được (đích là một thư mục) → lỗi, không để lại file tạm, không hỏng dữ liệu", () => {
      mkdirp(s.dir(t.paths));
      mkdirp(s.file(t.paths)); // file cấu hình là thư mục → không đọc/ghi được
      expect(() => s.hooks.install(opts())).toThrow();
      expect(statSync(s.file(t.paths)).isDirectory()).toBe(true);
      expect(leftovers(dirname(s.file(t.paths)))).toEqual([]);
      expect(s.hooks.state(t.paths).installed).toBe(false);
    });

    it("đổi dataDir (đường dẫn hook khác) → trạng thái 'outdated'; cài lại thì hết", () => {
      mkdirp(s.dir(t.paths));
      s.hooks.install(opts());
      const moved = { ...t.paths, dataDir: join(t.home, "khac", ".agent-island") };
      expect(s.hooks.state(moved, "win32")).toMatchObject({ installed: true, outdated: true });
      expect(s.hooks.state(t.paths, "win32").outdated).toBeUndefined();
      expect(s.hooks.install({ ...opts(), paths: moved }).changed).toBe(true);
      expect(s.hooks.state(moved, "win32").outdated).toBeUndefined();
    });

    it("thiếu Node → vẫn cài nhưng cảnh báo", () => {
      mkdirp(s.dir(t.paths));
      expect(s.hooks.install(opts({ hasNode: () => false })).warning).toMatch(/Node\.js/);
    });

    it("thư mục chứa dấu cách và ký tự Unicode vẫn cài/gỡ đúng", () => {
      const spaced: AdapterPaths = { ...t.paths, dataDir: join(t.home, "thư mục có dấu cách", ".agent-island") };
      mkdirp(s.dir(spaced));
      expect(s.hooks.install({ ...opts(), paths: spaced }).changed).toBe(true);
      expect(readFileSync(s.file(spaced), "utf8")).toContain("thư mục có dấu cách");
      expect(s.hooks.state(spaced, "win32").installed).toBe(true);
      expect(s.hooks.uninstall(spaced).changed).toBe(true);
    });
  });
}

// tránh cảnh báo "unused" khi một bộ test không dùng hết
void mkdirSync; void readdirSync; void rmSync; void writeFileSync;
