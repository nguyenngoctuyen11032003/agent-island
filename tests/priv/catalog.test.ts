import { describe, expect, it } from "vitest";
import { DATA_RULES, classifyData, dataDirProblem, exportDirName, externalLocations, hasDotDot, isInside, sanitizeForExport, shortPath } from "../../src/core/priv-data";
import { FAKE_ANTHROPIC } from "./helpers";

describe("sổ danh mục tệp dữ liệu", () => {
  it("MỌI luật bí mật đều KHÔNG được xuất và có lý do bỏ qua", () => {
    for (const r of DATA_RULES.filter((x) => x.secret)) {
      expect(r.export, r.id).toBe("none");
      expect(r.skip, r.id).toBeTruthy();
    }
  });
  it("tệp mang tên/đuôi nhạy cảm luôn là bí mật và không xuất, dù chưa có luật", () => {
    for (const n of ["token", "secrets.json", "la-secrets.json", "la-plugins.json", "island-cli.json", "calendar-accounts.json", "calendars.json", "remote-envs.json", "paired-devices.json", "phone-tls-key.pem", "clip.bin", "inbox", "inbox/inbox.db", "inbox/inbox.key", "inbox/inbox.db-wal"]) {
      const c = classifyData(n, n === "inbox");
      expect(c.secret, n).toBe(true);
      expect(c.export, n).toBe("none");
    }
    for (const n of ["my-token.txt", "x.pem", "x.key", "creds-password.json", "a.sqlite", "b.db", "private.json", "cookie-jar"]) {
      const c = classifyData(n);
      expect(c.secret, n).toBe(true);
      expect(c.export, n).toBe("none");
    }
  });
  it("tệp lạ: không xuất (danh sách cho phép), không bí mật nếu tên vô hại", () => {
    const c = classifyData("something-new.json");
    expect(c).toMatchObject({ secret: false, export: "none", skip: "unknown", keep: false });
  });
  it("dữ liệu người dùng đọc được thì xuất; script hook được giữ khi xóa", () => {
    for (const n of ["conversations.json", "tasks.json", "focus.json", "shelf.json", "reminders.json", "perm-rules.json"]) expect(classifyData(n).export, n).toBe("json");
    expect(classifyData("perm-log/decisions.1.ndjson").export).toBe("ndjson");
    expect(classifyData("perm-log/zzz").export).toBe("none");
    expect(classifyData("config.json").export).toBe("settings");
    for (const n of ["hook.js", "codex-hook.js", "agent-island-cursor-hook.js"]) expect(classifyData(n).keep, n).toBe(true);
    expect(classifyData("audio-helper.ps1").keep).toBe(false);
  });
});

describe("đường dẫn", () => {
  it("hasDotDot bắt mọi dạng leo thư mục", () => {
    for (const p of ["a/../b", "..\\x", "C:\\a\\..\\b", "/a/b/..", "../"]) expect(hasDotDot(p), p).toBe(true);
    for (const p of ["a/b..c", "...", "C:\\a\\.b", "/a/..b/c"]) expect(hasDotDot(p), p).toBe(false);
  });
  it("isInside so sánh theo đoạn đường dẫn, không theo tiền tố chuỗi", () => {
    expect(isInside("/a/b", "/a/b/c")).toBe(true);
    expect(isInside("/a/b", "/a/bc")).toBe(false);
    expect(isInside("/a/b", "/a/b")).toBe(false);
    expect(isInside("/a/b", "/a/b", true)).toBe(true);
    expect(isInside("/a/b", "/a/b/../c")).toBe(false);
  });
  it("shortPath rút gọn thư mục nhà thành ~", () => {
    expect(shortPath("C:\\Users\\x\\.agent-island\\token", "C:\\Users\\x")).toBe("~/.agent-island/token");
    expect(shortPath("C:\\Users\\xx\\a", "C:\\Users\\x")).toBe("C:/Users/xx/a");
  });
  it("dataDirProblem từ chối chỗ nguy hiểm", () => {
    const home = process.platform === "win32" ? "C:\\Users\\u" : "/home/u";
    const sep = process.platform === "win32" ? "\\" : "/";
    const root = process.platform === "win32" ? "C:\\" : "/";
    expect(dataDirProblem("relative/dir", home)).toBe("not-absolute");
    expect(dataDirProblem(home + sep + "a" + sep + ".." + sep + "b", home)).toBe("dotdot");
    expect(dataDirProblem(root, home)).toBe("root");
    expect(dataDirProblem(home, home)).toBe("contains-home");
    expect(dataDirProblem(root + (process.platform === "win32" ? "Users" : "home"), home)).toBe("contains-home");
    expect(dataDirProblem(home + sep + ".claude", home)).toBe("protected");
    expect(dataDirProblem(home + sep + ".codex" + sep + "x", home)).toBe("protected");
    expect(dataDirProblem(home + sep + ".agent-island", home)).toBeNull();
  });
  it("tên thư mục xuất ổn định và không có ký tự lạ", () => {
    expect(exportDirName(Date.UTC(2026, 0, 2, 3, 4, 5))).toBe("agent-island-export-20260102-030405");
  });
});

describe("sanitizeForExport", () => {
  it("bỏ khóa nhạy cảm có giá trị, che khóa API trong chuỗi, giữ số/cờ", () => {
    const stats = { redacted: 0, dropped: 0 };
    const out = sanitizeForExport({ title: "ok", apiKey: "x", nested: { Password: "p", token: "t", tokens: 120, secret: false, text: `khóa ${FAKE_ANTHROPIC} đây` }, list: [{ authorization: "Bearer abc" }] }, stats) as Record<string, any>;
    expect(out.apiKey).toBeUndefined();
    expect(out.nested.Password).toBeUndefined();
    expect(out.nested.token).toBeUndefined();
    expect(out.nested.tokens).toBe(120);
    expect(out.nested.secret).toBe(false);
    expect(out.nested.text).not.toContain(FAKE_ANTHROPIC);
    expect(out.list[0].authorization).toBeUndefined();
    expect(out.title).toBe("ok");
    expect(stats.dropped).toBe(4);
    expect(stats.redacted).toBeGreaterThanOrEqual(1);
  });
  it("chặn prototype pollution và đệ quy quá sâu", () => {
    const evil = JSON.parse('{"__proto__": {"x": 1}, "constructor": {"y": 2}, "a": 1}');
    const out = sanitizeForExport(evil) as Record<string, unknown>;
    expect(Object.keys(out)).toEqual(["a"]);
    let deep: unknown = "x";
    for (let i = 0; i < 100; i++) deep = { d: deep };
    expect(() => sanitizeForExport(deep)).not.toThrow();
  });
});

describe("externalLocations: tệp của bạn ở nơi khác", () => {
  it("liệt kê thư mục ghi chú, ảnh chụp, tải xuống, ~/.claude, ~/.codex; bỏ thư mục nằm trong thư mục dữ liệu và đường dẫn lạ", () => {
    const home = process.platform === "win32" ? "C:\\Users\\u" : "/home/u";
    const j = (...p: string[]) => [home, ...p].join(process.platform === "win32" ? "\\" : "/");
    const data = j(".agent-island");
    const ext = externalLocations({ features: { notes: { dir: j("Notes"), exportDir: "relative/x" }, quick: { shotDir: j(".agent-island", "shots") }, la: { integrations: { downloads: { dir: j("Downloads") } } } } }, home, data, j(".claude"), j(".codex"));
    const notes = ext.filter((x) => x.note === "ext_notes");
    expect(notes).toHaveLength(1);
    expect(ext.some((x) => x.note === "ext_notes_export")).toBe(false);
    expect(ext.some((x) => x.note === "ext_shots")).toBe(false);
    expect(ext.some((x) => x.note === "ext_downloads")).toBe(true);
    expect(ext.some((x) => x.note === "ext_claude")).toBe(true);
    expect(ext.some((x) => x.note === "ext_codex")).toBe(true);
    expect(ext.every((x) => x.action === "elsewhere")).toBe(true);
    // mặc định: Documents/AgentIsland-Notes
    expect(externalLocations({}, home, data, j(".claude"), j(".codex")).find((x) => x.note === "ext_notes")!.path).toContain("AgentIsland-Notes");
  });
});
