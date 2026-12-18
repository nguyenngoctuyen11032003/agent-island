import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { PATH_ENV_KEYS, SCRUB_ENV_KEYS, assertIsolated, baseConfig, buildEnv, isInside, layoutOf, makeIsolation, mergeConfig } from "../../../scripts/e2e/lib/isolate.mjs";

const cleanups: Array<() => void> = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });
const TMP = join(tmpdir(), "ai-e2e-unit-x");
const L = layoutOf(TMP);
const dirty = { USERPROFILE: "C:\\Users\\nguoi-dung", HOME: "C:\\Users\\nguoi-dung", AGENT_ISLAND_HOME: "C:\\Users\\nguoi-dung\\.agent-island", CLAUDE_CONFIG_DIR: "C:\\Users\\nguoi-dung\\.claude", ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "--require x", AGENT_ISLAND_DEV: "1", VSCODE_PID: "7", SystemRoot: "C:\\Windows", Path: "x" } as Record<string, string>;

describe("isInside", () => {
  it("con trong cha, không phân biệt hoa/thường và dấu gạch", () => {
    expect(isInside("D:/A/b/c", "d:\\a\\B")).toBe(true);
    expect(isInside("D:/A/b", "D:/A/b")).toBe(true);
  });
  it("không nhầm tiền tố tên (ab ≠ a/b)", () => {
    expect(isInside("D:/tmp/ab", "D:/tmp/a")).toBe(false);
    expect(isInside("D:/other", "D:/tmp")).toBe(false);
  });
  it("không bị đánh lừa bởi .. (đã chuẩn hóa)", () => {
    expect(isInside(join(TMP, "..", "khac"), TMP)).toBe(false);
  });
});

describe("buildEnv", () => {
  const env = buildEnv(dirty, L, { platform: "win32", systemRoot: "C:\\Windows" });
  it("mọi đường dẫn dữ liệu trỏ vào thư mục tạm; biến dev/Node bị xóa", () => {
    for (const k of PATH_ENV_KEYS) expect(isInside(env[k], TMP), k).toBe(true);
    for (const k of SCRUB_ENV_KEYS) expect(env[k], k).toBeUndefined();
  });
  it("PATH rút gọn (không thấy claude/codex/node của máy)", () => {
    expect(env.PATH).toBe("C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0");
  });
  it("extra thắng và không làm hỏng cô lập", () => {
    const e2 = buildEnv(dirty, L, { platform: "linux", extra: { AGENT_ISLAND_SETTINGS: "#privacy" } });
    expect(e2.AGENT_ISLAND_SETTINGS).toBe("#privacy");
    expect(e2.PATH).toBeUndefined(); // ngoài Windows không đụng PATH
  });
  it("không sửa đối tượng đầu vào", () => {
    expect(dirty.USERPROFILE).toBe("C:\\Users\\nguoi-dung");
    expect(dirty.ELECTRON_RUN_AS_NODE).toBe("1");
  });
});

describe("assertIsolated (chốt chặn trước khi chạy app)", () => {
  const args = [`--user-data-dir=${L.userData}`, "--remote-debugging-port=1"];
  const good = buildEnv(dirty, L, { platform: "win32" });
  it("cô lập đúng ⇒ qua", () => { expect(assertIsolated(good, args, TMP)).toBe(true); });
  for (const k of PATH_ENV_KEYS) {
    it(`${k} lọt ra ngoài thư mục tạm ⇒ ném lỗi`, () => {
      expect(() => assertIsolated({ ...good, [k]: "C:\\Users\\nguoi-dung\\x" }, args, TMP)).toThrow(/Cô lập KHÔNG đạt/);
    });
    it(`${k} thiếu ⇒ ném lỗi`, () => {
      const e = { ...good }; delete e[k];
      expect(() => assertIsolated(e, args, TMP)).toThrow(/chưa đặt/);
    });
  }
  it("thiếu hoặc lệch --user-data-dir ⇒ ném lỗi", () => {
    expect(() => assertIsolated(good, ["--remote-debugging-port=1"], TMP)).toThrow(/user-data-dir/);
    expect(() => assertIsolated(good, ["--user-data-dir=C:\\Users\\nguoi-dung\\AppData"], TMP)).toThrow(/ngoài thư mục tạm/);
  });
  it("ELECTRON_RUN_AS_NODE / NODE_OPTIONS còn sót ⇒ ném lỗi", () => {
    expect(() => assertIsolated({ ...good, ELECTRON_RUN_AS_NODE: "1" }, args, TMP)).toThrow(/ELECTRON_RUN_AS_NODE/);
    expect(() => assertIsolated({ ...good, NODE_OPTIONS: "--inspect" }, args, TMP)).toThrow(/NODE_OPTIONS/);
  });
  it("trỏ vào thư mục thật của người dùng ⇒ ném lỗi dù nằm trong 'tmp' giả", () => {
    expect(() => assertIsolated(good, args, "C:\\", { realHome: [L.claude] })).toThrow(/thư mục thật/);
  });
});

describe("cấu hình", () => {
  it("baseConfig xác định, không tự khởi động, bỏ onboarding", () => {
    const c = baseConfig({ port: 4242 });
    expect(c).toMatchObject({ port: 4242, onboarded: true, autostart: false, approveFromIsland: true });
  });
  it("mergeConfig trộn modules, không thay cả khối", () => {
    const m = mergeConfig(baseConfig({ port: 1 }), { modules: { liveactivity: true, system: true }, features: { a: 1 } });
    expect(m.modules.liveactivity).toBe(true);
    expect(m.modules.system).toBe(true);
    expect(m.modules.agents).toBe(true);
    expect(m.features).toEqual({ a: 1 });
  });
});

describe("makeIsolation", () => {
  it("tạo đủ thư mục + config.json, cấu hình dạng hàm thấy thư mục tạm, cleanup xóa đúng thư mục", () => {
    const iso = makeIsolation({ prefix: "ai-e2e-unit-", port: 5555, config: (l: { tmp: string }) => ({ features: { notes: { dir: join(l.tmp, "notes") } } }), files: { "data/x.txt": "hi" } });
    cleanups.push(iso.cleanup);
    for (const d of [iso.home, iso.userData, iso.profile, iso.claude, iso.codex, iso.appdata, iso.local]) expect(existsSync(d), d).toBe(true);
    const cfg = JSON.parse(readFileSync(join(iso.home, "config.json"), "utf8"));
    expect(cfg.port).toBe(5555);
    expect(cfg.features.notes.dir).toBe(join(iso.tmp, "notes"));
    expect(readFileSync(join(iso.home, "x.txt"), "utf8")).toBe("hi");
    iso.cleanup();
    expect(existsSync(iso.tmp)).toBe(false);
  });
  it("minimal: cấu hình mặc định của app (không ép bộ module rút gọn)", () => {
    const iso = makeIsolation({ prefix: "ai-e2e-unit-", port: 6000, minimal: true, config: { x: 1 } });
    cleanups.push(iso.cleanup);
    expect(iso.config.modules).toBeUndefined();
    expect(iso.config).toMatchObject({ port: 6000, onboarded: true, autostart: false, x: 1 });
  });
  it("cleanup KHÔNG xóa thư mục không phải do mình tạo (tên không bắt đầu 'ai-')", () => {
    const iso = makeIsolation({ prefix: "zz-unit-", port: 1 });
    iso.cleanup();
    expect(existsSync(iso.tmp)).toBe(true); // bị từ chối xóa
    // dọn tay (chỉ để test không để rác)
    cleanups.push(() => { try { rmSync(iso.tmp, { recursive: true, force: true }); } catch { /* bỏ qua */ } });
  });
});
