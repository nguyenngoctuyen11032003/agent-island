import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AUDIT_MAX_LINES, type CuAuditRecord } from "../../src/core/cu";
import { findApp, matchOpenWindow } from "../../src/main/cu/apps";
import { createAuditStore } from "../../src/main/cu/audit-store";
import { bundledMcpPath, buildMcpConfigFor, CLAUDE_TOOL_TIMEOUT_MS, CODEX_TOOL_TIMEOUT_SEC, installMcpServer, MCP_TOKEN_ENV } from "../../src/main/cu/mcp-config";
import { CALL_TIMEOUT_MS } from "../../src/mcp/cu-server/index";
import { makeEntry } from "../../src/main/launcher-index";
import cuFragment from "../../src/main/settings-fragments/cu";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "cu-test-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("findApp: tên mơ hồ thì không đoán", () => {
  const e = (name: string) => ({ name, path: `C:\\Start\\${name}.lnk`, folded: name.toLowerCase(), ext: ".lnk", rank: 0 }) as never;
  const all = ["Zalo", "Telegram Desktop", "Google Chrome", "Visual Studio Code", "Word"].map(e);
  it("mẩu chữ hay từ chung chung không mở bừa ứng dụng; tên thật, tên thiếu hãng vẫn mở", () => {
    for (const q of ["lo", "desktop", "app", "tele gram x", "gram"]) expect(findApp(q, all), q).toBeNull();
    for (const [q, n] of [["zalo", "Zalo"], ["chrome", "Google Chrome"], ["telegram", "Telegram Desktop"], ["studio code", "Visual Studio Code"], ["word", "Word"], ["visual studio", "Visual Studio Code"]]) expect(findApp(q!, all), q).toMatchObject({ label: n });
  });
});

describe("findApp: chỉ ứng dụng có sẵn + lối tắt Start Menu", () => {
  const entries = [makeEntry("C:\\Start\\Google Chrome.lnk", 0), makeEntry("C:\\Start\\Visual Studio Code.lnk", 0), makeEntry("C:\\Start\\Docs\\readme.txt", 1), makeEntry("C:\\Start\\Tool.exe", 0)];
  it("bảng cố định", () => {
    expect(findApp("Paint", [])).toEqual({ kind: "builtin", label: "Paint", exe: "mspaint.exe" }); expect(findApp("  MS   Paint ", [])).toMatchObject({ exe: "mspaint.exe" });
    expect(findApp("Máy tính", [])).toMatchObject({ exe: "calc.exe" }); expect(findApp("notepad", [])).toMatchObject({ exe: "notepad.exe" });
  });
  it("lối tắt trong chỉ mục (khớp đúng ưu tiên, rồi mờ)", () => {
    expect(findApp("google chrome", entries)).toMatchObject({ kind: "shortcut", path: "C:\\Start\\Google Chrome.lnk", label: "Google Chrome" }); expect(findApp("chrome", entries)).toMatchObject({ kind: "shortcut" });
    expect(findApp("vs code", entries)).toBeNull(); // không đoán bừa
  });
  it("không bao giờ trả tệp không phải lối tắt; tên quá ngắn/không có → null", () => {
    expect(findApp("readme", entries)).toBeNull(); expect(findApp("tool", entries)).toBeNull(); expect(findApp("x", entries)).toBeNull(); expect(findApp("nothing here", entries)).toBeNull();
  });
});

describe("cấu hình MCP", () => {
  const cfg = buildMcpConfigFor({ script: "C:\\Users\\a b\\.agent-island\\cu-mcp.js", port: 5555, token: "secret-token-1234567890" });
  it("Claude: JSON hợp lệ, command node, args có --port, KHÔNG chứa token (chỉ ${AGENT_ISLAND_CU_TOKEN})", () => {
    const j = JSON.parse(cfg.claudeJson) as { mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }> };
    const s = j.mcpServers["agent-island-cu"]!; expect(s.command).toBe("node"); expect(s.args).toEqual(["C:\\Users\\a b\\.agent-island\\cu-mcp.js", "--port", "5555"]); expect(s.env).toEqual({ [MCP_TOKEN_ENV]: "${AGENT_ISLAND_CU_TOKEN}" });
    expect(cfg.claudeArgs).toEqual(["--mcp-config", cfg.claudeJson, "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"]);
  });
  it("Codex: -c TOML nội tuyến (command, args, env_vars, duyệt trước công cụ), không token", () => {
    expect(cfg.codexArgs).toEqual(["-c", 'mcp_servers.agent-island-cu.command="node"', "-c", 'mcp_servers.agent-island-cu.args=["C:\\\\Users\\\\a b\\\\.agent-island\\\\cu-mcp.js", "--port", "5555"]', "-c", 'mcp_servers.agent-island-cu.env_vars=["AGENT_ISLAND_CU_TOKEN"]', "-c", 'mcp_servers.agent-island-cu.default_tools_approval_mode="approve"', "-c", "mcp_servers.agent-island-cu.tool_timeout_sec=86500"]);
    // Lời gọi được giữ suốt lúc trợ lý nhường người dùng (không giới hạn): CLI phải đợi ít nhất bằng máy chủ MCP (mặc định Codex chỉ 60 s).
    expect(CALL_TIMEOUT_MS).toBeGreaterThanOrEqual(24 * 60 * 60_000); expect(CODEX_TOOL_TIMEOUT_SEC * 1000).toBeGreaterThanOrEqual(CALL_TIMEOUT_MS);
  });
  it("Claude: máy chủ có hạn gọi công cụ dài (không đặt thì lời gọi im quá 30 phút bị coi là chết)", () => {
    const s = (JSON.parse(cfg.claudeJson) as { mcpServers: Record<string, { timeout?: number }> }).mcpServers["agent-island-cu"]!;
    expect(s.timeout).toBe(CLAUDE_TOOL_TIMEOUT_MS); expect(CLAUDE_TOOL_TIMEOUT_MS).toBeGreaterThanOrEqual(CALL_TIMEOUT_MS);
  });
  it("token CHỈ nằm ở env; không có trong bất kỳ đối số dòng lệnh nào", () => {
    expect(cfg.env).toEqual({ AGENT_ISLAND_CU_TOKEN: "secret-token-1234567890" });
    for (const s of [cfg.claudeJson, ...cfg.claudeArgs, ...cfg.codexArgs]) expect(s).not.toContain("secret-token");
  });
  it("sao chép máy chủ MCP ra thư mục dữ liệu; chạy lại không ghi đè khi giống; lỗi khi thiếu nguồn", () => {
    const d = tmp(); const src = join(d, "src.js"); writeFileSync(src, "console.log(1)"); const dest = join(d, "out", "cu-mcp.js");
    expect(installMcpServer(src, dest)).toBe(dest); expect(readFileSync(dest, "utf8")).toBe("console.log(1)");
    writeFileSync(src, "console.log(2)"); installMcpServer(src, dest); expect(readFileSync(dest, "utf8")).toBe("console.log(2)");
    expect(() => installMcpServer(join(d, "none.js"), dest)).toThrow(/Không tìm thấy/);
    expect(bundledMcpPath("D:/a/dist/main/main/cu").replace(/\\/g, "/")).toMatch(/D:\/a\/dist\/main\/mcp\/cu-server\/index\.js$/);
  });
});

const rec = (seq: number, over: Partial<CuAuditRecord> = {}): CuAuditRecord => ({ ts: 1000 + seq, sid: "s", seq, type: "click", risk: "medium", decision: "approved", ok: true, summary: `hành động ${seq}`, sensitive: false, ...over });

describe("kho nhật ký", () => {
  it("ghi, đọc (mới nhất trước), xóa; tệp riêng tư không chứa chuỗi nguy hiểm", () => {
    const f = join(tmp(), "a", "cu-audit.jsonl"); const s = createAuditStore(f);
    expect(s.list(10)).toEqual([]); for (let i = 1; i <= 5; i++) s.append(rec(i, i === 3 ? { summary: "Gõ sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEF\u202e" } : {}));
    expect(s.list(3).map((r) => r.seq)).toEqual([5, 4, 3]); expect(readFileSync(f, "utf8")).not.toMatch(/abcdefghijklmnopqrstuvwxyz0123456789|\u202e/);
    s.clear(); expect(s.list(10)).toEqual([]); expect(existsSync(f)).toBe(false); s.append(rec(9)); expect(s.list(10)).toHaveLength(1);
  });
  it("vòng giới hạn: vượt ngưỡng thì thu gọn, giữ bản mới nhất", () => {
    const f = join(tmp(), "cu-audit.jsonl"); const s = createAuditStore(f);
    for (let i = 0; i < AUDIT_MAX_LINES + 300; i++) s.append(rec(i));
    const lines = readFileSync(f, "utf8").split("\n").filter(Boolean); expect(lines.length).toBeLessThanOrEqual(Math.floor(AUDIT_MAX_LINES * 1.1) + 1); expect(s.list(1)[0]!.seq).toBe(AUDIT_MAX_LINES + 299);
  });
  it("dòng hỏng bị bỏ qua, không làm hỏng việc đọc", () => {
    const f = join(tmp(), "cu-audit.jsonl"); const s = createAuditStore(f); s.append(rec(1)); writeFileSync(f, readFileSync(f, "utf8") + "{hỏng\n"); s.append(rec(2)); expect(s.list(10).map((r) => r.seq)).toEqual([2, 1]);
  });
  it("lỗi ghi đĩa không ném (chỉ ghi log)", () => {
    const logs: string[] = []; const s = createAuditStore(join(tmp(), "x\0bad", "f.jsonl"), (m) => logs.push(m)); expect(() => s.append(rec(1))).not.toThrow(); expect(logs.length).toBe(1);
  });
});

describe("mảnh cài đặt cu", () => {
  it("MẶC ĐỊNH TẮT; mặc định hợp lý", () => {
    expect(cuFragment.defaults).toEqual({ enabled: false, level: "ask-high", hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 90, showPointer: true, yieldToUser: false, rev: 2 });
    expect(cuFragment.validate(undefined, cuFragment.defaults).enabled).toBe(false); expect(cuFragment.validate({ enabled: "yes" }, cuFragment.defaults).enabled).toBe(false);
  });
  it("kiểm tra đầu vào: kẹp số, mức lạ, phím tắt yếu/hệ thống bị bỏ", () => {
    const v = (raw: unknown) => cuFragment.validate(raw, cuFragment.defaults);
    expect(v({ enabled: true, level: "ask-high", maxActionsPerMin: 0 })).toMatchObject({ enabled: true, level: "ask-high", maxActionsPerMin: 1 });
    expect(v({ enabled: true, maxMinutes: 45 })).not.toHaveProperty("maxMinutes"); // phiên không còn hạn giờ
    expect(v({ level: "bypass" }).level).toBe("ask-high");
    for (const hk of ["Alt+F4", "Ctrl+S", "Win+S", "", "garbage", 5, "Ctrl+Alt+Delete"]) expect(v({ hotkey: hk }).hotkey).toBe("Ctrl+Alt+Shift+S");
    expect(v({ hotkey: "shift+ctrl+K" }).hotkey).toBe("Ctrl+Shift+K");
  });
  it("con trỏ của trợ lý: bật sẵn; cài đặt lưu từ bản cũ (chưa có mục này) nâng lên thành bật mà giữ nguyên phần còn lại; đã tắt thì vẫn tắt; giá trị lạ giữ mức đang dùng", () => {
    const old = { enabled: true, level: "ask-high", maxMinutes: 45, hotkey: "Ctrl+Shift+K", maxActionsPerMin: 60 };
    const { maxMinutes: _gone, ...kept } = old;
    expect(cuFragment.validate(old, cuFragment.defaults)).toEqual({ ...kept, showPointer: true, yieldToUser: false, rev: 2 });
    const off = cuFragment.validate({ ...old, showPointer: false }, cuFragment.defaults); expect(off.showPointer).toBe(false);
    expect(cuFragment.validate({ ...off, showPointer: "có" }, off).showPointer).toBe(false);
  });
  it("cài đặt lưu từ bản đầu: chuyển MỘT LẦN sang chỉ hỏi việc nguy hiểm; chọn lại hỏi-từ-vừa sau đó thì giữ", () => {
    const load = (raw: unknown) => cuFragment.validate(raw, cuFragment.defaults);
    const old = load({ enabled: true, level: "ask-medium", maxMinutes: 45 });
    expect(old).toMatchObject({ enabled: true, level: "ask-high", rev: 2 });
    // Người dùng chọn lại trong Cài đặt: bản vá được trộn với giá trị đang dùng rồi mới kiểm.
    const chosen = cuFragment.validate({ ...old, level: "ask-medium" }, old);
    expect(chosen.level).toBe("ask-medium"); expect(load(JSON.parse(JSON.stringify(chosen))).level).toBe("ask-medium");
    // Cài đặt của bản giữa (đã có autoStart, chưa có rev) giữ nguyên lựa chọn.
    expect(load({ enabled: true, level: "ask-medium", autoStart: false }).level).toBe("ask-medium");
  });
  it("không có mức nào cho phép bỏ qua hỏi: SESSION_LEVELS chỉ có hai giá trị", async () => {
    const { SESSION_LEVELS } = await import("../../src/core/cu"); expect([...SESSION_LEVELS]).toEqual(["ask-medium", "ask-high"]);
  });
  it("có dataNotice vi+en", () => { expect(cuFragment.dataNotice?.vi.length).toBeGreaterThan(40); expect(cuFragment.dataNotice?.en).toMatch(/off by default/); });
});

describe("findApp: tên gọi chung như khi mở bằng giọng (open_app của điều khiển máy)", () => {
  const e = (name: string) => makeEntry(`C:\\Start\\${name}.lnk`, 0);
  const all = ["Microsoft Edge", "Excel", "Word", "PowerPoint", "Windows PowerShell"].map(e);
  it("trình duyệt, bảng tính, soạn thảo, trình chiếu; cài đặt và thư mục tải xuống đi qua explorer với đối số cố định", () => {
    expect(findApp("trình duyệt", all)).toMatchObject({ kind: "shortcut", label: "Microsoft Edge" });
    expect(findApp("bảng tính", all)).toMatchObject({ label: "Excel" });
    expect(findApp("soạn thảo", all)).toMatchObject({ label: "Word" });
    expect(findApp("trình chiếu", all)).toMatchObject({ label: "PowerPoint" });
    expect(findApp("cài đặt", all)).toEqual({ kind: "builtin", label: "Settings", exe: "explorer.exe", args: ["ms-settings:"] });
    expect(findApp("thư mục tải xuống", all)).toEqual({ kind: "builtin", label: "Downloads", exe: "explorer.exe", args: ["shell:Downloads"] });
    expect(findApp("trình duyệt", [])).toBeNull();
  });
  it("mở Cài đặt không được coi cửa sổ File Explorer đang mở là Cài đặt", () => {
    const wins = [{ t: "Documents", e: "explorer.exe" }, { t: "Settings", e: "ApplicationFrameHost.exe" }];
    expect(matchOpenWindow(findApp("cài đặt", all)!, wins)).toBe(wins[1]);
    expect(matchOpenWindow(findApp("thư mục tải xuống", all)!, [wins[0]!])).toBeNull();
  });
});
