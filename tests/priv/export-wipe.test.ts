import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportData } from "../../src/main/priv/export";
import { nodePrivFs, type PrivFs } from "../../src/main/priv/fs";
import { dataInventory } from "../../src/main/priv/inventory";
import { wipeData, wipePreview, wipeProblem } from "../../src/main/priv/wipe";
import { FAKE_ANTHROPIC, MARK, listAll, readAllText, sandbox, seed, type Sandbox } from "./helpers";

let sb: Sandbox;
const T0 = Date.UTC(2026, 5, 1, 10, 0, 0);
beforeEach(() => { sb = sandbox(); seed(sb.dataDir); });
afterEach(() => sb.cleanup());

/** Tạo junction (thư mục) không cần quyền admin trên Windows; symlink thư mục trên Linux/macOS. */
function link(target: string, at: string): boolean {
  try { symlinkSync(target, at, "junction"); return true; } catch { return false; }
}

describe("kiểm kê dữ liệu", () => {
  it("liệt kê tệp thật với đường dẫn rút gọn ~, kích thước, cờ secret, cờ có xuất được", () => {
    const inv = dataInventory(sb.env);
    const by = (p: string) => inv.find((i) => i.path === p)!;
    expect(by("~/.agent-island/token")).toMatchObject({ secret: true, exportable: false, kind: "secrets" });
    expect(by("~/.agent-island/token").bytes).toBe(MARK.token.length);
    expect(by("~/.agent-island/inbox/inbox.key")).toMatchObject({ secret: true, kind: "inbox" });
    expect(by("~/.agent-island/inbox/inbox.db")).toMatchObject({ secret: true });
    expect(by("~/.agent-island/conversations.json")).toMatchObject({ secret: false, exportable: true });
    expect(by("~/.agent-island/hook.js")).toMatchObject({ action: "keep", note: "keep_hook" });
    expect(by("~/.agent-island/lyrics/")).toMatchObject({ dir: true, files: 1, exportable: false });
    expect(by("~/.agent-island/voice/").bytes).toBe(2000);
    expect(by("~/.agent-island/weird-token.txt").secret).toBe(true);
    expect(by("~/.agent-island/mystery.dat")).toMatchObject({ secret: false, exportable: false });
    for (const i of inv) { expect(i.path.startsWith("~/")).toBe(true); expect(i.path).not.toContain(sb.root); }
  });
  it("thư mục chưa có → danh sách rỗng, không ném lỗi", () => {
    expect(dataInventory({ ...sb.env, dataDir: join(sb.root, "none") })).toEqual([]);
  });
  it("liên kết trong thư mục dữ liệu được báo là liên kết và không bị đi theo", () => {
    mkdirSync(join(sb.outside, "big"), { recursive: true });
    writeFileSync(join(sb.outside, "big", "x.bin"), "y".repeat(5000));
    if (!link(join(sb.outside, "big"), join(sb.dataDir, "evil"))) return;
    const it = dataInventory(sb.env).find((i) => i.path.endsWith("/evil"))!;
    expect(it).toMatchObject({ bytes: 0, note: "symlink", exportable: false });
  });
});

describe("Xuất dữ liệu", () => {
  const dest = () => { const d = join(sb.root, "Downloads"); mkdirSync(d, { recursive: true }); return d; };
  const settingsJson = { version: 1, data: { language: "vi" } };

  it("ghi bản sao đọc được + manifest + README; KHÔNG BAO GIỜ có bí mật/token/khóa/tệp mã hóa", () => {
    const d = dest();
    const r = exportData(sb.env, d, { now: T0, appVersion: "9.9.9", settingsJson });
    expect(r.ok).toBe(true);
    // So theo đường dẫn thật: trên runner Windows thư mục tạm có thể là tên ngắn (RUNNER~1) còn bản xuất trả tên dài.
    expect(r.dir && realpathSync.native(r.dir).toLowerCase().startsWith(realpathSync.native(d).toLowerCase())).toBe(true);
    const files = listAll(r.dir!);
    expect(files).toEqual(expect.arrayContaining(["manifest.json", "README.md", "data/settings.json", "data/conversations.json", "data/tasks.json", "data/focus.json", "data/shelf.json", "data/perm-rules.json", "data/perm-log__decisions.ndjson", "data/phone-log.ndjson"]));
    // không tệp nào của bí mật/đệm/kỹ thuật được sao chép
    for (const bad of ["token", "secrets.json", "la-secrets.json", "la-plugins.json", "calendar-accounts.json", "calendars.json", "remote-envs.json", "paired-devices.json", "phone-tls-key.pem", "island-cli.json", "clip.bin", "inbox.db", "inbox.key", "weird-token.txt", "mystery.dat", "spool", "hook.js", "main.log", "model.bin"]) {
      expect(files.some((f) => f.includes(bad)), bad).toBe(false);
    }
    // không giá trị bí mật nào xuất hiện ở BẤT KỲ nội dung nào của bản xuất
    const text = readAllText(r.dir!);
    for (const [k, v] of Object.entries(MARK)) expect(text.includes(v), k).toBe(false);
    expect(text).not.toContain(FAKE_ANTHROPIC);
    expect(text).not.toContain("hunter2hunter2");
    expect(text).not.toContain("CLIENT-SECRET-0099");
    expect(text).not.toContain(sb.dataDir);
    expect(text).not.toContain("BEGIN PRIVATE KEY");
    // dữ liệu người dùng vẫn đọc được
    expect(JSON.parse(readFileSync(join(r.dir!, "data", "tasks.json"), "utf8"))).toEqual({ tasks: [{ id: "t1", title: "Mua sữa" }] });
    const conv = JSON.parse(readFileSync(join(r.dir!, "data", "conversations.json"), "utf8"))[0];
    expect(conv).toMatchObject({ title: "Chuyện trò", tokens: 120 });
    expect(conv.apiKey).toBeUndefined();
    // ndjson: dòng hỏng bị bỏ, khóa nhạy cảm bị bỏ
    const nd = readFileSync(join(r.dir!, "data", "perm-log__decisions.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(nd).toEqual([{ at: 1, tool: "Bash", answer: "allow" }, { at: 2 }]);
    expect(JSON.parse(readFileSync(join(r.dir!, "data", "settings.json"), "utf8"))).toEqual(settingsJson);
  });

  it("manifest liệt kê đúng tệp đã xuất và tệp bỏ qua kèm lý do; số liệu khớp kết quả", () => {
    const r = exportData(sb.env, dest(), { now: T0, appVersion: "1.2.3", settingsJson });
    const m = JSON.parse(readFileSync(join(r.dir!, "manifest.json"), "utf8"));
    expect(m).toMatchObject({ format: 1, app: "Agent Island", appVersion: "1.2.3", exportedAt: "2026-06-01T10:00:00.000Z" });
    expect(m.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(["data/tasks.json"]));
    const skipped = Object.fromEntries(m.skipped.map((s: { name: string; reason: string }) => [s.name, s.reason]));
    expect(skipped).toMatchObject({ token: "secret", "secrets.json": "encrypted", "clip.bin": "encrypted", "inbox/": "encrypted", "la-plugins.json": "secret", "mystery.dat": "unknown", "lyrics/": "cache", "logs/": "technical", "weird-token.txt": "secret" });
    expect(m.redactedValues).toBeGreaterThanOrEqual(1);
    expect(m.droppedKeys).toBeGreaterThanOrEqual(2);
    expect(r.files).toBe(m.files.length + 2);
    expect(r.bytes).toBeGreaterThan(0);
    // README song ngữ
    expect(readFileSync(join(r.dir!, "README.md"), "utf8")).toMatch(/KHÔNG BAO GIỜ[\s\S]*NEVER/);
  });

  it("không cung cấp cài đặt đã lọc thì KHÔNG sao chép config.json thô", () => {
    const r = exportData(sb.env, dest(), { now: T0 });
    expect(listAll(r.dir!).some((f) => f.includes("config"))).toBe(false);
    expect(readAllText(r.dir!)).not.toContain("CLIENT-SECRET-0099");
  });

  it("không ghi đè: xuất hai lần cùng giây tạo hai thư mục khác nhau; tệp có sẵn trong đích còn nguyên", () => {
    const d = dest();
    writeFileSync(join(d, "agent-island-export-20260601-100000"), "TỆP CỦA TÔI"); // trùng tên với thư mục sẽ tạo
    writeFileSync(join(d, "notes.txt"), "giữ nguyên");
    const a = exportData(sb.env, d, { now: T0, settingsJson });
    const b = exportData(sb.env, d, { now: T0, settingsJson });
    expect(a.ok && b.ok).toBe(true);
    expect(new Set([a.dir, b.dir, join(d, "agent-island-export-20260601-100000")]).size).toBe(3);
    expect(readFileSync(join(d, "agent-island-export-20260601-100000"), "utf8")).toBe("TỆP CỦA TÔI");
    expect(readFileSync(join(d, "notes.txt"), "utf8")).toBe("giữ nguyên");
  });

  it("PrivFs.writeNew không bao giờ ghi đè tệp có sẵn", () => {
    const p = join(sb.outside, "x.txt");
    nodePrivFs.writeNew(p, "một");
    expect(() => nodePrivFs.writeNew(p, "hai")).toThrow();
    expect(readFileSync(p, "utf8")).toBe("một");
  });

  it("từ chối đích sai: tương đối, có .., không tồn tại, là tệp, rỗng, quá dài, ký tự NUL, kiểu lạ", () => {
    const cases: Array<[unknown, string]> = [
      ["relative/dir", "not-absolute"], ["", "bad-path"], [undefined, "bad-path"], [42, "bad-path"], [{}, "bad-path"], ["C:\\a\u0000b", "bad-path"], ["x".repeat(1001), "bad-path"],
      [`${sb.root}${sep}Downloads${sep}..${sep}outside`, "dotdot"], [join(sb.root, "không-có"), "not-a-directory"], [join(sb.dataDir, "token"), "not-a-directory"],
    ];
    for (const [arg, err] of cases) expect(exportData(sb.env, arg, { now: T0 }), String(arg)).toEqual({ ok: false, error: err });
  });

  it("từ chối đích nằm TRONG thư mục dữ liệu: chính nó, thư mục con, và junction/symlink trỏ vào đó", () => {
    expect(exportData(sb.env, sb.dataDir, { now: T0 })).toEqual({ ok: false, error: "dest-inside-data" });
    mkdirSync(join(sb.dataDir, "sub"), { recursive: true });
    expect(exportData(sb.env, join(sb.dataDir, "sub"), { now: T0 })).toEqual({ ok: false, error: "dest-inside-data" });
    const viaLink = join(sb.root, "shortcut");
    if (link(sb.dataDir, viaLink)) expect(exportData(sb.env, viaLink, { now: T0 })).toEqual({ ok: false, error: "dest-inside-data" });
    expect(readdirNames(sb.dataDir)).not.toContain("agent-island-export");
  });

  it("đích là thư mục chứa thư mục dữ liệu (vd. thư mục nhà) vẫn được: bản xuất nằm ngoài dữ liệu", () => {
    const r = exportData(sb.env, sb.home, { now: T0, settingsJson });
    expect(r.ok).toBe(true);
    expect(r.dir!.startsWith(join(sb.dataDir))).toBe(false);
  });

  it("tệp dữ liệu là liên kết trỏ ra ngoài thì không được đọc/xuất; tệp quá lớn và JSON hỏng bị bỏ qua có lý do", () => {
    writeFileSync(join(sb.outside, "stolen.json"), JSON.stringify({ stolen: "STOLEN-CONTENT" }));
    let fileLinked = true;
    try { rmSyncSafe(join(sb.dataDir, "study.json")); symlinkSync(join(sb.outside, "stolen.json"), join(sb.dataDir, "study.json"), "file"); } catch { fileLinked = false; }
    writeFileSync(join(sb.dataDir, "game.json"), "{ không phải json");
    writeFileSync(join(sb.dataDir, "schedules.json"), "[" + "1,".repeat(3000) + "1]");
    const r = exportData(sb.env, dest(), { now: T0, settingsJson, maxFileBytes: 5000 });
    expect(readAllText(r.dir!)).not.toContain("STOLEN-CONTENT");
    const m = JSON.parse(readFileSync(join(r.dir!, "manifest.json"), "utf8"));
    const skipped = Object.fromEntries(m.skipped.map((s: { name: string; reason: string }) => [s.name, s.reason]));
    expect(skipped["game.json"]).toBe("unreadable");
    expect(skipped["schedules.json"]).toBe("too-large");
    if (fileLinked) expect(skipped["study.json"]).toBe("unreadable");
  });

  it("lỗi ghi giữa chừng: không ném, trả lỗi gọn", () => {
    const failing: PrivFs = { ...nodePrivFs, writeNew: (p, d) => { if (p.endsWith("manifest.json")) throw new Error("đĩa đầy"); nodePrivFs.writeNew(p, d); } };
    expect(exportData({ ...sb.env, fs: failing }, dest(), { now: T0 })).toEqual({ ok: false, error: "write-failed" });
  });
});

const readdirNames = (d: string) => listAll(d);
function rmSyncSafe(p: string) { try { nodePrivFs.unlink(p); } catch { /* chưa có */ } }

describe("Xóa toàn bộ dữ liệu", () => {
  const canary = () => {
    const notes = join(sb.home, "Documents", "AgentIsland-Notes"); mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "ghi-chu.md"), "GHI CHÚ CỦA TÔI");
    writeFileSync(join(sb.home, ".claude", "settings.json"), '{"hooks":"CLAUDE-CANARY"}');
    writeFileSync(join(sb.home, ".codex", "hooks.json"), "CODEX-CANARY");
    writeFileSync(join(sb.outside, "keep.txt"), "NGOÀI");
    return notes;
  };
  const canaryOk = (notes: string) => {
    expect(readFileSync(join(notes, "ghi-chu.md"), "utf8")).toBe("GHI CHÚ CỦA TÔI");
    expect(readFileSync(join(sb.home, ".claude", "settings.json"), "utf8")).toContain("CLAUDE-CANARY");
    expect(readFileSync(join(sb.home, ".codex", "hooks.json"), "utf8")).toBe("CODEX-CANARY");
    expect(readFileSync(join(sb.outside, "keep.txt"), "utf8")).toBe("NGOÀI");
  };

  it("BẮT BUỘC confirm === true: mọi giá trị khác bị từ chối và không xóa gì", async () => {
    const before = listAll(sb.dataDir);
    for (const c of [undefined, false, "true", 1, "yes", null, {}, [true]]) {
      const r = await wipeData(sb.env, { confirm: c });
      expect(r).toMatchObject({ ok: false, removed: 0, restart: false, error: "confirm-required" });
    }
    expect(listAll(sb.dataDir)).toEqual(before);
  });

  it("xem trước = đúng những gì bị xóa; giữ script hook; liệt kê riêng tệp ở nơi khác", async () => {
    const notes = canary();
    const snap = { notesDir: notes, features: {} as Record<string, unknown> };
    const prev = wipePreview(sb.env, snap);
    const del = prev.filter((p) => p.action === "delete"), keep = prev.filter((p) => p.action === "keep"), ext = prev.filter((p) => p.action === "elsewhere");
    expect(keep.map((k) => k.path).sort()).toEqual(["~/.agent-island/codex-hook.js", "~/.agent-island/hook.js"]);
    expect(ext.some((e) => e.note === "ext_notes" && e.path.endsWith("AgentIsland-Notes"))).toBe(true);
    expect(ext.some((e) => e.note === "ext_claude")).toBe(true);
    expect(del.length).toBeGreaterThan(10);
    const before = listAll(sb.dataDir);
    const r = await wipeData(sb.env, { confirm: true });
    const after = listAll(sb.dataDir);
    expect(r).toMatchObject({ ok: true, restart: true, kept: 2, failed: 0 });
    expect(after).toEqual(["codex-hook.js", "hook.js"]);
    // xem trước khớp thực tế: mọi mục "delete" cấp một đã biến mất, mọi mục "keep" còn
    for (const d of del) { const top = d.path.replace("~/.agent-island/", "").replace(/\/$/, "").split("/")[0]!; expect(after.includes(top) || after.includes(top + "/"), d.path).toBe(false); }
    expect(before.length).toBeGreaterThan(after.length);
    expect(r.removed).toBeGreaterThanOrEqual(del.length);
    expect(r.bytes).toBeGreaterThan(MARK.token.length);
    canaryOk(notes);
  });

  it("xóa cả bí mật do app tạo (token, khóa mã hóa, kho khóa, băm token) và gọi kho bí mật trong bộ nhớ", async () => {
    let cleared = 0;
    await wipeData(sb.env, { confirm: true, secretStore: { clearAll: () => { cleared++; } } });
    expect(cleared).toBe(1);
    for (const n of ["token", "secrets.json", "la-secrets.json", "la-plugins.json", "calendar-accounts.json", "inbox", "clip.bin", "phone-tls-key.pem", "island-cli.json"]) expect(existsSync(join(sb.dataDir, n)), n).toBe(false);
  });

  it("thư mục dữ liệu chưa có: thành công, không có gì để xóa", async () => {
    const r = await wipeData({ ...sb.env, dataDir: join(sb.home, ".agent-island-nope") }, { confirm: true });
    expect(r).toMatchObject({ ok: true, removed: 0, restart: false });
  });

  describe("tấn công đường dẫn", () => {
    it("thư mục dữ liệu bị đặt sai (AGENT_ISLAND_HOME): thư mục nhà, tổ tiên của nhà, gốc ổ đĩa, ~/.claude, ~/.codex, tương đối, có ..", async () => {
      canary();
      const root = process.platform === "win32" ? sb.root.slice(0, 3) : "/";
      const evil: Array<[string, string]> = [
        [sb.home, "contains-home"], [sb.root, "contains-home"], [root, "root"], [join(sb.home, ".claude"), "protected"], [join(sb.home, ".codex"), "protected"],
        ["relative", "not-absolute"], [sb.dataDir + "\\..\\..", "dotdot"], [`${sb.dataDir}${sep}..${sep}..${sep}x`, "dotdot"],
      ];
      for (const [dir, err] of evil) {
        const r = await wipeData({ ...sb.env, dataDir: dir }, { confirm: true });
        expect(r, dir).toMatchObject({ ok: false, removed: 0, error: err });
        expect(wipePreview({ ...sb.env, dataDir: dir })).toEqual([]);
      }
      expect(existsSync(join(sb.home, ".claude", "settings.json"))).toBe(true);
      expect(existsSync(join(sb.dataDir, "token"))).toBe(true);
    });

    it("thư mục không có dấu hiệu của app (không phải .agent-island, không có tệp của app) thì từ chối", async () => {
      const docs = join(sb.home, "Documents");
      mkdirSync(docs, { recursive: true });
      writeFileSync(join(docs, "luận-văn.docx"), "QUAN TRỌNG");
      expect(wipeProblem({ ...sb.env, dataDir: docs })).toBe("not-app-dir");
      const r = await wipeData({ ...sb.env, dataDir: docs }, { confirm: true });
      expect(r).toMatchObject({ ok: false, error: "not-app-dir" });
      expect(readFileSync(join(docs, "luận-văn.docx"), "utf8")).toBe("QUAN TRỌNG");
    });

    it("thư mục dữ liệu là junction/symlink trỏ ra chỗ khác (nhà người dùng): từ chối, không xóa gì", async () => {
      const fake = join(sb.root, "fakedata");
      if (!link(sb.home, fake)) return;
      const r = await wipeData({ ...sb.env, dataDir: fake }, { confirm: true });
      expect(r.ok).toBe(false);
      expect(existsSync(join(sb.home, ".claude"))).toBe(true);
      expect(existsSync(join(sb.dataDir, "token"))).toBe(true);
    });

    it("liên kết (junction) bên trong thư mục dữ liệu trỏ ra ngoài: chỉ gỡ liên kết, đích còn nguyên", async () => {
      const notes = canary();
      mkdirSync(join(sb.outside, "precious"), { recursive: true });
      writeFileSync(join(sb.outside, "precious", "do-not-delete.txt"), "ĐỪNG XÓA");
      if (!link(join(sb.outside, "precious"), join(sb.dataDir, "evil"))) return;
      mkdirSync(join(sb.dataDir, "nested"), { recursive: true });
      expect(link(sb.home, join(sb.dataDir, "nested", "home-link"))).toBe(true); // trỏ vào cả thư mục nhà!
      const r = await wipeData(sb.env, { confirm: true });
      expect(r.failed).toBe(0);
      expect(existsSync(join(sb.dataDir, "evil"))).toBe(false);
      expect(existsSync(join(sb.dataDir, "nested"))).toBe(false);
      expect(readFileSync(join(sb.outside, "precious", "do-not-delete.txt"), "utf8")).toBe("ĐỪNG XÓA");
      expect(existsSync(join(sb.home, ".claude", "settings.json"))).toBe(true);
      canaryOk(notes);
    });

    it("tệp là symlink tới tệp ngoài: chỉ gỡ liên kết, tệp đích còn", async () => {
      const target = join(sb.outside, "keep.txt"); writeFileSync(target, "NGOÀI");
      try { symlinkSync(target, join(sb.dataDir, "shortcut.txt"), "file"); } catch { return; /* cần quyền trên Windows */ }
      await wipeData(sb.env, { confirm: true });
      expect(existsSync(join(sb.dataDir, "shortcut.txt"))).toBe(false);
      expect(readFileSync(target, "utf8")).toBe("NGOÀI");
    });

    it("xem trước và xóa không bao giờ chạm đường dẫn tuyệt đối lạ: các mục chỉ lấy từ tên bên trong thư mục dữ liệu", async () => {
      // một tệp có tên giống đường dẫn tuyệt đối/.. chỉ là TÊN tệp, không được hiểu là đường dẫn
      const weird = process.platform === "win32" ? "C！Users！x" : "..x";
      writeFileSync(join(sb.dataDir, weird), "x");
      const prev = wipePreview(sb.env);
      expect(prev.every((p) => p.action !== "delete" || p.path.startsWith("~/.agent-island/"))).toBe(true);
      await wipeData(sb.env, { confirm: true });
      expect(existsSync(join(sb.dataDir, weird))).toBe(false);
    });
  });

  it("lỗi xóa một tệp: tiếp tục xóa phần còn lại, báo ok=false + partial, không nuốt lỗi", async () => {
    const flaky: PrivFs = { ...nodePrivFs, unlink: (p) => { if (p.endsWith("focus.json")) throw Object.assign(new Error("EPERM"), { code: "EPERM" }); nodePrivFs.unlink(p); } };
    const r = await wipeData({ ...sb.env, fs: flaky }, { confirm: true });
    expect(r).toMatchObject({ ok: false, restart: true, error: "partial", failed: 1 });
    expect(existsSync(join(sb.dataDir, "focus.json"))).toBe(true);
    expect(existsSync(join(sb.dataDir, "token"))).toBe(false);
  });

  it("kho bí mật trong bộ nhớ ném lỗi: đếm là lỗi, tệp vẫn đã xóa", async () => {
    const r = await wipeData(sb.env, { confirm: true, secretStore: { clearAll: () => { throw new Error("x"); } } });
    expect(r.ok).toBe(false);
    expect(r.failed).toBe(1);
    expect(existsSync(join(sb.dataDir, "token"))).toBe(false);
  });
});
