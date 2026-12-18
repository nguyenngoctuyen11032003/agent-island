import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addHooks, disableStatusChain, enableStatusChain, hookCommand, install, removeHooks, statusLineInfo, uninstall } from "../../src/cli/hooks-config";
import { analyzeHooks } from "../../src/core/startup-hooks";
import { CHAIN_FLAG, chainStatusLine, decodeChain, encodeChain, MAX_CHAIN_COMMAND, rebaseStatusLine, splitStatusCommand, statusLineState, unchainStatusLine } from "../../src/core/statusline-chain";

const HOOK = "C:\\Users\\Ten Có Dấu\\.agent-island\\hook.js";
const BASE = `${hookCommand(HOOK)} --status`;
const USER_SL = { type: "command", command: 'bash ~/.claude/statusline.sh --theme "tối" && echo ✓', padding: 2 };

describe("mã hóa phần nối", () => {
  it("vòng đi vòng về với tiếng Việt, dấu ngoặc kép, ký tự lạ; chỉ gồm [A-Za-z0-9_-]", () => {
    for (const s of ['bash x.sh', 'node "C:\\a b\\c.js" --x "y"', "echo tiếng Việt ✓ 😀 && true | cat", "a".repeat(1500)]) {
      const e = encodeChain(s);
      expect(e).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeChain(e)).toBe(s);
    }
  });
  it("giải mã chuỗi lạ trả null, không ném", () => {
    expect(decodeChain("")).toBeNull();
    expect(decodeChain("!!")).toBeNull();
    expect(decodeChain("/w")).toBeNull();
    expect(decodeChain("_w")).toBeNull(); // 0xFF: UTF-8 không hợp lệ
  });
  it("tách lệnh của ta khỏi phần nối", () => {
    expect(splitStatusCommand(BASE)).toEqual({ base: BASE });
    const c = `${BASE} ${CHAIN_FLAG} ${encodeChain("bash x.sh")}`;
    expect(splitStatusCommand(c)).toEqual({ base: BASE, chain: "bash x.sh" });
  });
});

describe("trạng thái và nối/gỡ (thuần)", () => {
  it("nhận diện trạng thái", () => {
    expect(statusLineState(undefined)).toBe("none");
    expect(statusLineState({ type: "command", command: BASE })).toBe("ours");
    expect(statusLineState({ type: "command", command: `${BASE} --chain ${encodeChain("x")}` })).toBe("chained");
    expect(statusLineState(USER_SL)).toBe("foreign");
    expect(statusLineState({ type: "static", command: "x" } as never)).toBe("unsupported");
    expect(statusLineState({ type: "command" })).toBe("unsupported");
    expect(statusLineState("abc" as never)).toBe("unsupported");
  });
  it("nối giữ nguyên trường khác; gỡ khôi phục NGUYÊN đối tượng gốc", () => {
    const c = chainStatusLine(USER_SL, BASE)!;
    expect(c.padding).toBe(2);
    expect(statusLineState(c)).toBe("chained");
    expect(unchainStatusLine(c)).toEqual(USER_SL);
  });
  it("không nối được: lệnh quá dài, đã là của ta, không phải dạng lệnh", () => {
    expect(chainStatusLine({ type: "command", command: "x".repeat(MAX_CHAIN_COMMAND + 1) }, BASE)).toBeNull();
    expect(chainStatusLine({ type: "command", command: BASE }, BASE)).toBeNull();
    expect(chainStatusLine({ type: "static" } as never, BASE)).toBeNull();
  });
  it("đổi đường dẫn hook.js vẫn giữ phần nối", () => {
    const c = chainStatusLine(USER_SL, BASE)!;
    const moved = rebaseStatusLine(c, "node \"D:\\moi\\.agent-island\\hook.js\" --status");
    expect(unchainStatusLine(moved)).toEqual(USER_SL);
    expect(moved.command).toContain("D:\\moi");
  });
});

describe("addHooks / removeHooks với status line", () => {
  it("không có status line → đặt của ta; gỡ → xóa", () => {
    const next = addHooks({}, hookCommand(HOOK), false);
    expect(next.statusLine).toEqual({ type: "command", command: BASE });
    expect(removeHooks(next).statusLine).toBeUndefined();
  });
  it("status line riêng + KHÔNG xác nhận → để nguyên (hành vi cũ)", () => {
    expect(addHooks({ statusLine: USER_SL }, hookCommand(HOOK), false).statusLine).toEqual(USER_SL);
  });
  it("status line riêng + xác nhận → nối; cài lại không nối chồng; gỡ hook khôi phục nguyên bản", () => {
    const a = addHooks({ statusLine: USER_SL }, hookCommand(HOOK), false, { chainStatus: true });
    expect(statusLineState(a.statusLine)).toBe("chained");
    const again = addHooks(a, hookCommand(HOOK), true);
    expect(again.statusLine).toEqual(a.statusLine);
    expect(removeHooks(again).statusLine).toEqual(USER_SL);
  });
});

describe("tệp settings.json giả", () => {
  let dir: string, file: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "qa-sl-")); file = join(dir, "settings.json"); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const backups = () => readdirSync(dir).filter((n) => n.endsWith(".agent-island.bak"));
  const USER = { model: "opus", env: { A: "1" }, statusLine: USER_SL, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo của tôi" }] }] } };

  it("bật nối: sao lưu NGUYÊN VĂN, giữ mọi mục khác, statusLine thành lệnh nối", () => {
    const raw = JSON.stringify(USER, null, 2);
    writeFileSync(file, raw);
    const r = enableStatusChain(file, HOOK);
    expect(r).toMatchObject({ ok: true, changed: true, state: "chained" });
    expect(backups()).toHaveLength(1);
    expect(readFileSync(join(dir, backups()[0]!), "utf8")).toBe(raw);
    const s = read();
    expect(s.model).toBe("opus");
    expect(s.env).toEqual({ A: "1" });
    expect(s.hooks).toEqual(USER.hooks);
    expect(s.statusLine.padding).toBe(2);
    expect(splitStatusCommand(s.statusLine.command).chain).toBe(USER_SL.command);
  });
  it("tắt: khôi phục đúng status line cũ; bật lặp lại là no-op không tạo thêm bản sao lưu", () => {
    writeFileSync(file, JSON.stringify(USER));
    enableStatusChain(file, HOOK);
    const n = backups().length;
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: true, changed: false });
    expect(backups()).toHaveLength(n);
    expect(disableStatusChain(file)).toMatchObject({ ok: true, changed: true, state: "foreign" });
    expect(read().statusLine).toEqual(USER_SL);
    expect(disableStatusChain(file)).toMatchObject({ ok: true, changed: false });
  });
  it("chưa có settings.json: bật tạo mới (không có gì để sao lưu), tắt xóa statusLine", () => {
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: true, state: "ours", backup: null });
    expect(read().statusLine.command).toBe(BASE);
    expect(disableStatusChain(file)).toMatchObject({ ok: true, changed: true, state: "none" });
    expect(read().statusLine).toBeUndefined();
  });
  it("JSON hỏng: không sửa, không ghi, báo bad-json", () => {
    writeFileSync(file, "{ hỏng");
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: false, error: "bad-json" });
    expect(readFileSync(file, "utf8")).toBe("{ hỏng");
    expect(backups()).toHaveLength(0);
    expect(statusLineInfo(file)).toHaveProperty("error");
  });
  it("statusLine không phải dạng lệnh: từ chối, không đụng", () => {
    writeFileSync(file, JSON.stringify({ statusLine: { type: "static", text: "x" } }));
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: false, error: "unsupported" });
    expect(read().statusLine).toEqual({ type: "static", text: "x" });
  });
  it("lệnh quá dài: từ chối", () => {
    writeFileSync(file, JSON.stringify({ statusLine: { type: "command", command: "x".repeat(MAX_CHAIN_COMMAND + 5) } }));
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: false, error: "too-long" });
  });
  it("BOM UTF-8 ở đầu tệp vẫn đọc được", () => {
    writeFileSync(file, "\uFEFF" + JSON.stringify(USER));
    expect(enableStatusChain(file, HOOK)).toMatchObject({ ok: true, state: "chained" });
  });
  it("cài hook thường (install) không đụng status line riêng; gỡ hook (uninstall) khôi phục status line đã nối", () => {
    writeFileSync(file, JSON.stringify(USER));
    install(file, HOOK, false, () => true);
    expect(read().statusLine).toEqual(USER_SL);
    enableStatusChain(file, HOOK);
    install(file, HOOK, true, () => true); // cài lại có xin quyền: phần nối phải còn
    expect(statusLineInfo(file)).toMatchObject({ state: "chained" });
    expect(uninstall(file)).toMatchObject({ changed: true });
    expect(read().statusLine).toEqual(USER_SL);
    expect(existsSync(file)).toBe(true);
  });
  it("kiểm lệch hook (startup-hooks) không coi phần nối là lệch", () => {
    writeFileSync(file, JSON.stringify(USER));
    install(file, HOOK, false, () => true);
    enableStatusChain(file, HOOK);
    const data = read();
    const cmd = hookCommand(HOOK);
    const d = analyzeHooks({ agent: "claude", data, expectedCommand: cmd, expectedPath: HOOK, events: Object.keys(data.hooks).filter((e) => e !== "Stop"), permissionEvent: "PermissionRequest", mark: "agent-island", scriptExists: () => true, expectedStatusCommand: `${cmd} --status` });
    expect(d.reasons).not.toContain("status-line");
  });
});

describe("mkdirSync dự phòng", () => {
  it("tạo thư mục cha khi ghi", () => {
    const d = mkdtempSync(join(tmpdir(), "qa-sl2-"));
    try {
      const f = join(d, "a", "b", "settings.json");
      mkdirSync(join(d, "a"));
      expect(enableStatusChain(f, HOOK)).toMatchObject({ ok: true });
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
