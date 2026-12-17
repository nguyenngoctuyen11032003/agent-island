import { describe, expect, it, vi } from "vitest";
import { Frecency } from "../../src/core/lnc-frecency";
import { LAUNCHER_GROUPS, LAUNCHER_MAX_ROWS, LAUNCHER_QUERY_MAX_CHARS, DEFAULT_LAUNCHER_SETTINGS, type LauncherSettings, type LauncherResponse } from "../../src/core/m8-types";
import { makeEntry } from "../../src/main/launcher-index";
import { createLauncherEngine, cleanQuery } from "../../src/main/launcher/engine";
import type { LauncherDeps, LauncherProvider, LauncherSource } from "../../src/main/launcher/types";

const NOW = Date.UTC(2026, 4, 12, 3, 0); // 12/05/2026 03:00 UTC = 10:00 Hà Nội

function mk(over: Partial<LauncherDeps> & { settings?: Partial<LauncherSettings> } = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const settings: LauncherSettings = { ...DEFAULT_LAUNCHER_SETTINGS, sources: { ...DEFAULT_LAUNCHER_SETTINGS.sources }, ...over.settings };
  const { settings: _s, ...rest } = over;
  const deps: LauncherDeps = {
    now: () => NOW, vi: () => true, settings: () => settings, focusMinutes: () => 25, localZone: () => "Asia/Ho_Chi_Minh",
    apps: () => [makeEntry("C:\\Start\\Google Chrome.lnk", 0), makeEntry("C:\\Start\\Visual Studio Code.lnk", 0), makeEntry("C:\\Start\\Notepad.lnk", 0)],
    files: () => [makeEntry("C:\\Users\\u\\Documents\\bao cao chrome.docx", 1), makeEntry("C:\\Users\\u\\Pictures\\meo.png", 1), makeEntry("C:\\Users\\u\\Pictures\\cho.jpg", 1)],
    indexReady: () => true, indexing: () => false,
    openPath: async (p) => { calls.push(["openPath", p]); return ""; },
    showInFolder: (p) => { calls.push(["showInFolder", p]); },
    openExternal: (u) => { calls.push(["openExternal", u]); },
    copyText: (t) => { calls.push(["copy", t]); },
    startTimer: (m, l) => { calls.push(["timer", m, l]); return true; },
    startAgent: async (a, t) => { calls.push(["agent", a, t]); return { ok: true }; },
    runCommand: (id, arg) => { calls.push(["cmd", id, arg]); },
    addTask: (t) => { calls.push(["addTask", t]); return { ok: true }; },
    addNote: (t) => { calls.push(["addNote", t]); return { ok: true }; },
    confirmMail: (f) => { calls.push(["confirmMail", f]); return { ok: true }; },
    confirmEvent: (f) => { calls.push(["confirmEvent", f]); return { ok: true }; },
    ...rest,
  };
  return { deps, calls, settings };
}
const rows = (r: LauncherResponse) => r.groups.flatMap((g) => g.rows);
const titles = (r: LauncherResponse) => rows(r).map((x) => x.title);

describe("engine: tìm kiếm thường", () => {
  it("ứng dụng trước tệp; luôn có dòng web ở cuối; seq được trả lại", async () => {
    const { deps } = mk();
    const e = createLauncherEngine(deps);
    const r = await e.query("chrome", 7);
    expect(r.seq).toBe(7);
    expect(r.mode).toBe("search");
    expect(r.groups.map((g) => g.id)).toEqual(["apps", "files", "web"]);
    expect(titles(r)[0]).toBe("Google Chrome");
    expect(rows(r).length).toBeLessThanOrEqual(LAUNCHER_MAX_ROWS);
  });
  it("không dấu / sai chính tả / chữ cái đầu", async () => {
    const e = createLauncherEngine(mk().deps);
    expect(titles(await e.query("vsc"))).toContain("Visual Studio Code");
    expect(titles(await e.query("chorme"))).toContain("Google Chrome");
    expect(titles(await e.query("bao cao"))).toContain("bao cao chrome.docx");
  });
  it("loại tệp: 'images'", async () => {
    const e = createLauncherEngine(mk().deps);
    const r = await e.query("images");
    expect(r.groups.map((g) => g.id)).toEqual(["files"]);
    expect(titles(r).sort()).toEqual(["cho.jpg", "meo.png"]);
  });
  it("rỗng → không có gì", async () => {
    const r = await createLauncherEngine(mk().deps).query("   ");
    expect(r.groups).toEqual([]);
  });
  it("chạy ứng dụng / hiện trong thư mục; id cũ bị từ chối", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    const r1 = await e.query("chrome");
    const id = rows(r1)[0]!.id;
    expect(await e.run(id)).toEqual({ ok: true, message: "", close: true });
    expect(calls.at(-1)).toEqual(["openPath", "C:\\Start\\Google Chrome.lnk"]);
    await e.run(id, { alt: true });
    expect(calls.at(-1)).toEqual(["showInFolder", "C:\\Start\\Google Chrome.lnk"]);
    await e.query("notepad");
    expect((await e.run(id)).ok).toBe(false); // id của lần trả lời trước
    expect((await e.run("../../etc")).ok).toBe(false);
    expect((await e.run(undefined as unknown as string)).ok).toBe(false);
  });
  it("openPath lỗi → ok=false, không đóng", async () => {
    const { deps } = mk({ openPath: async () => "Không mở được" });
    const e = createLauncherEngine(deps);
    const r = await e.query("chrome");
    expect(await e.run(rows(r)[0]!.id)).toEqual({ ok: false, message: "Không mở được", close: false });
  });
});

describe("engine: tiền tố", () => {
  it("= tính toán và đổi đơn vị", async () => {
    const e = createLauncherEngine(mk().deps);
    const r = await e.query("=2+3*4");
    expect(r.mode).toBe("calc");
    expect(titles(r)).toEqual(["= 14"]);
    const u = await e.query("= 10 km to mi");
    expect(u.groups.map((g) => g.id)).toEqual(["units"]);
    expect(titles(u)[0]).toBe("6.21371 mi");
    expect((await e.query("=abc+")).note).toMatch(/Không hiểu/);
  });
  it("tính toán không cần tiền tố khi rõ là phép tính; chép kết quả", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    const r = await e.query("2+2");
    expect(r.groups[0]!.id).toBe("calc");
    await e.run(rows(r)[0]!.id);
    expect(calls.at(-1)).toEqual(["copy", "4"]);
  });
  it("đổi đơn vị, múi giờ, hẹn giờ, agent, web", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    expect(titles(await e.query("100f sang c"))[0]).toBe("37.7778 °C");
    const z = await e.query("time tokyo");
    expect(z.groups[0]!.id).toBe("zones");
    expect(titles(z)[0]).toBe("12:00 · Tokyo");
    expect(titles(await e.query("9am hanoi in tokyo"))[0]).toContain("11:00");
    const t = await e.query("5 min");
    expect(t.groups[0]!.id).toBe("timer");
    await e.run(rows(t)[0]!.id);
    expect(calls.at(-1)).toEqual(["timer", 5, "5′"]);
    const a = await e.query("claude fix the tests");
    expect(a.groups.map((g) => g.id)).toContain("agent");
    expect(a.groups.map((g) => g.id)).not.toContain("web");
    await e.run(rows(a).find((x) => x.group === "agent")!.id);
    expect(calls.at(-1)).toEqual(["agent", "claude", "fix the tests"]);
    const w = await e.query("g thời tiết");
    await e.run(rows(w).find((x) => x.group === "web")!.id);
    expect(calls.at(-1)).toEqual(["openExternal", "https://duckduckgo.com/?q=th%E1%BB%9Di%20ti%E1%BA%BFt"]);
  });
  it("> lệnh island: khớp, tham số phút, thi hành qua hàm truyền vào", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    const r = await e.query(">cai dat");
    expect(r.mode).toBe("command");
    expect(titles(r)[0]).toBe("Mở Cài đặt");
    await e.run(rows(r)[0]!.id);
    expect(calls.at(-1)).toEqual(["cmd", "settings:open", undefined]);
    const f = await e.query("> focus 45");
    expect(titles(f)[0]).toBe("Bắt đầu tập trung 45 phút");
    await e.run(rows(f)[0]!.id);
    expect(calls.at(-1)).toEqual(["cmd", "focus:start", 45]);
    expect((await e.query(">")).groups[0]!.rows.length).toBeGreaterThan(3); // liệt kê lệnh
    const none = await e.query(">zqxjkv");
    expect(none.groups).toEqual([]);
  });
  it("không có runCommand → lệnh bị bỏ qua êm", async () => {
    const r = await createLauncherEngine(mk({ runCommand: undefined }).deps).query(">settings");
    expect(r.groups).toEqual([]);
  });
  it("t và n: thêm việc/ghi chú qua hàm truyền vào; thiếu hàm → ghi chú", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    const t = await e.query("t mua sữa");
    expect(t.mode).toBe("task");
    expect(titles(t)[0]).toBe("Thêm việc: mua sữa");
    await e.run(rows(t)[0]!.id);
    expect(calls.at(-1)).toEqual(["addTask", "mua sữa"]);
    const n = await e.query("n ý tưởng mới");
    await e.run(rows(n)[0]!.id);
    expect(calls.at(-1)).toEqual(["addNote", "ý tưởng mới"]);
    const bare = await createLauncherEngine(mk({ addTask: undefined }).deps).query("t mua sữa");
    expect(bare.groups).toEqual([]);
    expect(bare.note).toMatch(/chưa được kết nối/);
  });
  it("từ khóa thường không bị nhầm thành tiền tố", async () => {
    const e = createLauncherEngine(mk().deps);
    for (const q of ["tm", "note", "calc", "task"]) expect((await e.query(q)).mode).toBe("search");
  });
});

describe("engine: m và c chỉ soạn, xác nhận mới thi hành", () => {
  it("m: draft mail, KHÔNG gọi confirmMail khi chưa confirm", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    const r = await e.query("m an@x.com | Họp | Mai 9h nhé");
    expect(r.mode).toBe("mail");
    expect(r.draft).toEqual({ kind: "mail", fields: { to: "an@x.com", subject: "Họp", body: "Mai 9h nhé" }, needsConfirm: true });
    const id = rows(r)[0]!.id;
    for (const o of [undefined, {}, { confirm: false }, { alt: true }, { confirm: "true" as unknown as boolean }, { confirm: 1 as unknown as boolean }]) {
      const res = await e.run(id, o);
      expect(res.ok).toBe(false);
      expect(res.close).toBe(false);
    }
    expect(calls.filter((c) => c[0] === "confirmMail")).toHaveLength(0);
    const ok = await e.run(id, { confirm: true });
    expect(ok).toEqual({ ok: true, message: "", close: true });
    expect(calls.filter((c) => c[0] === "confirmMail")).toEqual([["confirmMail", { to: "an@x.com", subject: "Họp", body: "Mai 9h nhé" }]]);
  });
  it("c: draft sự kiện, giờ/ngày/thời lượng; chỉ thi hành khi confirm", async () => {
    const { deps, calls } = mk();
    const e = createLauncherEngine(deps);
    // NOW = 12/05/2026 theo UTC; máy test có thể ở múi giờ khác nên chỉ kiểm cấu trúc ngày.
    const r = await e.query("c họp nhóm 3pm ngày mai 45 phút");
    expect(r.draft?.kind).toBe("event");
    expect(r.draft?.needsConfirm).toBe(true);
    expect(r.draft?.fields).toMatchObject({ title: "họp nhóm", time: "15:00", durationMin: "45" });
    expect(r.draft?.fields.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.draft?.fields.start).toBe(`${r.draft!.fields.date}T15:00`);
    const id = rows(r)[0]!.id;
    expect((await e.run(id)).ok).toBe(false);
    expect(calls.filter((c) => c[0] === "confirmEvent")).toHaveLength(0);
    expect((await e.run(id, { confirm: true })).ok).toBe(true);
    expect(calls.filter((c) => c[0] === "confirmEvent")).toHaveLength(1);
  });
  it("m/c thiếu hàm thi hành: confirm cũng không làm gì ngoài báo lỗi", async () => {
    const { deps } = mk({ confirmMail: undefined });
    const e = createLauncherEngine(deps);
    const r = await e.query("m an@x.com nội dung");
    const res = await e.run(rows(r)[0]!.id, { confirm: true });
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/chưa được kết nối/);
  });
  it("thân rỗng → không có dòng, không có draft", async () => {
    const e = createLauncherEngine(mk().deps);
    for (const q of ["m ", "c ", "m an@x.com"]) { const r = await e.query(q); expect(r.draft, q).toBeUndefined(); expect(rows(r), q).toEqual([]); }
  });
});

describe("engine: tổng ≤ 8 và tôn trọng settings.sources", () => {
  const src = (name: string): LauncherSource => ({ search: (q) => Array.from({ length: 10 }, (_, i) => ({ id: `${name}${i}`, title: `${name} ${q} ${i}`, score: 0.9 - i / 20 })), open: vi.fn() });
  it("mọi nguồn đều đầy → vẫn ≤ 8 dòng", async () => {
    const apps = Array.from({ length: 30 }, (_, i) => makeEntry(`C:\\S\\report app ${i}.lnk`, 0));
    const files = Array.from({ length: 30 }, (_, i) => makeEntry(`C:\\D\\report file ${i}.txt`, 1));
    const { deps } = mk({ apps: () => apps, files: () => files, inbox: src("mail"), calendar: src("cal"), notes: src("note"), clipboard: src("clip"), tasks: src("task") });
    const r = await createLauncherEngine(deps).query("report");
    expect(rows(r).length).toBe(LAUNCHER_MAX_ROWS);
    expect(r.groups.map((g) => g.id)).toContain("web");
    expect(new Set(rows(r).map((x) => x.id)).size).toBe(rows(r).length);
  });
  it("nhóm tắt → không có dòng của nhóm đó và nguồn không bị gọi", async () => {
    const inbox = src("mail"); const spy = vi.spyOn(inbox, "search");
    const { deps } = mk({ inbox, calendar: src("cal"), settings: { sources: { ...DEFAULT_LAUNCHER_SETTINGS.sources, inbox: false, files: false } } });
    const r = await createLauncherEngine(deps).query("chrome");
    const ids = r.groups.map((g) => g.id);
    expect(ids).not.toContain("inbox");
    expect(ids).not.toContain("files");
    expect(ids).toContain("calendar");
    expect(spy).not.toHaveBeenCalled();
  });
  it("tắt hết → trả rỗng", async () => {
    const off = Object.fromEntries(LAUNCHER_GROUPS.map((g) => [g, false])) as LauncherSettings["sources"];
    const r = await createLauncherEngine(mk({ settings: { sources: off } }).deps).query("chrome");
    expect(r.groups).toEqual([]);
  });
  it("enabled=false → trả rỗng kèm ghi chú", async () => {
    const r = await createLauncherEngine(mk({ settings: { enabled: false } }).deps).query("chrome");
    expect(r.groups).toEqual([]);
    expect(r.note).toMatch(/tắt/);
  });
  it("nguồn ngoài mở được qua open(id, alt)", async () => {
    const inbox = src("mail");
    const { deps } = mk({ inbox });
    const e = createLauncherEngine(deps);
    const r = await e.query("hop dong");
    const row = rows(r).find((x) => x.group === "inbox")!;
    await e.run(row.id, { alt: true });
    expect(inbox.open).toHaveBeenCalledWith(expect.stringMatching(/^mail/), true);
  });
});

describe("engine: bền vững", () => {
  it("nguồn ném lỗi hoặc treo → bị bỏ qua, phần còn lại vẫn trả về", async () => {
    const bad: LauncherProvider = { id: "bad", group: "notes", modes: ["search"], search: () => { throw new Error("hỏng"); } };
    const hang: LauncherProvider = { id: "hang", group: "inbox", modes: ["search"], search: () => new Promise(() => {}) };
    const rej: LauncherProvider = { id: "rej", group: "calendar", modes: ["search"], search: () => Promise.reject(new Error("x")) };
    const { deps } = mk();
    const e = createLauncherEngine(deps, { providers: [bad, hang, rej, ...((await import("../../src/main/launcher/providers")).defaultProviders())], timeoutMs: 30 });
    const r = await e.query("chrome");
    expect(titles(r)[0]).toBe("Google Chrome");
  });
  it("câu gõ cũ về muộn không ghi đè hành động của câu mới", async () => {
    let release!: () => void;
    const slow: LauncherProvider = { id: "slow", group: "notes", modes: ["search"], search: (ctx) => ctx.text === "slow" ? new Promise((r) => { release = () => r([{ title: "S", score: 50, run: () => ({ ok: true }) }]); }) : [] };
    const { deps } = mk();
    const e = createLauncherEngine(deps, { providers: [slow, ...((await import("../../src/main/launcher/providers")).defaultProviders())] });
    const old = e.query("slow", 1);
    const fresh = await e.query("chrome", 2);
    release();
    await old;
    expect((await e.run(rows(fresh)[0]!.id)).ok).toBe(true);
  });
  it("câu gõ bị cắt độ dài và ký tự điều khiển", () => {
    expect(cleanQuery("a".repeat(LAUNCHER_QUERY_MAX_CHARS + 50)).length).toBe(LAUNCHER_QUERY_MAX_CHARS);
    expect(cleanQuery("a\u0000b\u0007c\n")).toBe("abc\n");
    expect(cleanQuery(42)).toBe("");
  });
  it("không timer nào còn sống sau truy vấn (không poll khi rảnh)", async () => {
    vi.useFakeTimers();
    try {
      const e = createLauncherEngine(mk().deps);
      await e.query("chrome"); await e.query("=1+1"); await e.query("t abc");
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});

describe("engine: xếp hạng theo mức dùng", () => {
  const mkFre = () => new Frecency({ path: "x", fs: { readFile: async () => { throw new Error(); }, writeFile: async () => {}, rename: async () => {}, unlink: async () => {} }, now: () => NOW, setTimer: () => 0, clearTimer: () => {} });
  const apps = () => [makeEntry("C:\\S\\Edge Browser.lnk", 0), makeEntry("C:\\S\\Edge Tools.lnk", 0)];

  it("mục hay mở lên đầu khi điểm gần nhau; chạy xong được ghi nhận", async () => {
    const frecency = mkFre();
    const { deps } = mk({ apps, frecency });
    const e = createLauncherEngine(deps);
    const first = await e.query("edge");
    const titleBefore = titles(first)[0];
    const other = rows(first).find((x) => x.title !== titleBefore && x.group === "apps")!;
    await e.run(other.id);
    await e.run((await e.query("edge")).groups[0]!.rows.find((x) => x.title === other.title)!.id);
    const after = await e.query("edge");
    expect(titles(after)[0]).toBe(other.title);
  });
  it("settings.frecency=false → không ghi, không cộng điểm", async () => {
    const frecency = mkFre();
    const rec = vi.spyOn(frecency, "record");
    const { deps } = mk({ apps, frecency, settings: { frecency: false } });
    const e = createLauncherEngine(deps);
    const r = await e.query("edge");
    await e.run(rows(r)[0]!.id);
    expect(rec).not.toHaveBeenCalled();
  });
  it("mục không chạy được thì không được tính là đã dùng", async () => {
    const frecency = mkFre();
    const { deps } = mk({ apps, frecency, openPath: async () => "lỗi" });
    const e = createLauncherEngine(deps);
    const r = await e.query("edge");
    await e.run(rows(r)[0]!.id);
    expect(frecency.size).toBe(0);
  });
});

describe("engine: tệp gần đây", () => {
  it("lấy từ deps.recent, bỏ trùng với chỉ mục, hiện trong thư mục dùng đích lối tắt", async () => {
    const list = vi.fn(async () => [{ path: "C:\\Recent\\bao cao chrome.docx.lnk", name: "bao cao chrome.docx.lnk", mtime: NOW - 3600_000 }, { path: "C:\\Recent\\ke hoach.xlsx.lnk", name: "ke hoach.xlsx.lnk", mtime: NOW - 7200_000 }]);
    const target = vi.fn((p: string) => (p.includes("ke hoach") ? "D:\\Work\\ke hoach.xlsx" : null));
    const { deps, calls } = mk({ recent: { list, target } });
    const e = createLauncherEngine(deps);
    e.warm();
    const r = await e.query("ke hoach");
    expect(titles(r)).toContain("ke hoach.xlsx");
    const row = rows(r).find((x) => x.title === "ke hoach.xlsx")!;
    expect(row.sub).toBe("Gần đây");
    await e.run(row.id, { alt: true });
    expect(calls.at(-1)).toEqual(["showInFolder", "D:\\Work\\ke hoach.xlsx"]);
    const r2 = await e.query("bao cao");
    expect(titles(r2).filter((t) => t.toLowerCase() === "bao cao chrome.docx")).toHaveLength(1); // bỏ trùng với chỉ mục
    expect(list).toHaveBeenCalledTimes(1);
  });
});
