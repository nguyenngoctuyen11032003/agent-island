import { describe, expect, it } from "vitest";
import { parseWindowDump, pickTab, pickWindow, type PickInput, type WinInfo } from "../../src/platform/window-pick";
import { WindowMemory } from "../../src/platform/window-memory";
import { parseIdeFolders, workspaceOf } from "../../src/platform/ide-windows";

let z = 0;
const w = (hwnd: number, pid: number, title: string, exe: string): WinInfo => ({ hwnd, pid, title, exe, z: z++ });
const input = (windows: WinInfo[], over: Partial<PickInput> = {}): PickInput => ({ windows, chain: [], projectName: "proj", vscode: false, ...over });
const ok = (r: ReturnType<typeof pickWindow>) => { if (!r.ok) throw new Error(r.reason); return r; };
const CODE = "code.exe";

describe("nhiều cửa sổ VS Code cùng một tiến trình", () => {
  const folders = ["d:\\Code\\ICS\\Agent_Island"];
  const two = () => [w(1, 50, "Agent_Island - Visual Studio Code", CODE), w(2, 50, "Visual Studio Code", CODE)];

  it("phiên ở cửa sổ KHÔNG mở thư mục (cwd = thư mục cá nhân): loại cửa sổ thuộc dự án khác, không mơ hồ", () => {
    const r = ok(pickWindow(input(two(), { vscode: true, chain: [10, 20, 50], projectName: "TUYEN", cwd: "C:\\Users\\TUYEN", ideFolders: folders })));
    expect(r.win.hwnd).toBe(2);
    expect(r.ambiguous).toBe(false);
  });
  it("phiên trong thư mục CON của workspace: chọn cửa sổ của workspace chứa nó", () => {
    const r = ok(pickWindow(input(two(), { vscode: true, chain: [10, 50], projectName: "renderer", cwd: "D:\\Code\\ICS\\Agent_Island\\src\\renderer", ideFolders: folders })));
    expect(r.win.hwnd).toBe(1);
    expect(r.ambiguous).toBe(false);
  });
  it("dự án tên 'Code' không khớp nhầm với đuôi 'Visual Studio Code'", () => {
    const wins = [w(1, 50, "a.ts - other - Visual Studio Code", CODE), w(2, 50, "b.ts - Code - Visual Studio Code", CODE)];
    const r = ok(pickWindow(input(wins, { vscode: true, chain: [50], projectName: "Code", cwd: "D:\\Code" })));
    expect(r.win.hwnd).toBe(2);
    expect(r.ambiguous).toBe(false);
  });
  it("cùng tên thư mục ở hai cửa sổ: cửa sổ đã học lúc người dùng gửi lệnh quyết định", () => {
    const wins = [w(1, 50, "proj - Visual Studio Code", CODE), w(2, 50, "proj - Visual Studio Code", CODE)];
    const r = ok(pickWindow(input(wins, { vscode: true, chain: [50], learned: [{ hwnd: 2, pid: 50 }] })));
    expect(r.win.hwnd).toBe(2);
    expect(r.ambiguous).toBe(false);
  });
  it("tiêu đề nói rõ dự án thì thắng cửa sổ học nhầm (lệnh tự động chạy khi bạn đang ở cửa sổ khác)", () => {
    const r = ok(pickWindow(input(two(), { vscode: true, chain: [50], projectName: "Agent_Island", cwd: "d:\\Code\\ICS\\Agent_Island", ideFolders: folders, learned: [{ hwnd: 2, pid: 50 }] })));
    expect(r.win.hwnd).toBe(1);
  });
  it("HWND đã học bị Windows cấp lại cho tiến trình khác thì bỏ qua", () => {
    const wins = [w(1, 50, "proj - Visual Studio Code", CODE), w(2, 77, "proj - Visual Studio Code", CODE), w(3, 50, "proj - Visual Studio Code", CODE)];
    expect(ok(pickWindow(input(wins, { vscode: true, chain: [50], learned: [{ hwnd: 2, pid: 50 }] }))).ambiguous).toBe(true);
  });
  it("thật sự không phân biệt được: bấm lại thì chuyển sang cửa sổ kế tiếp rồi quay vòng", () => {
    const wins = [w(1, 50, "proj - Visual Studio Code", CODE), w(2, 50, "proj - Visual Studio Code", CODE)];
    const pick = (tried: number[]) => ok(pickWindow(input(wins, { vscode: true, chain: [50], tried }))).win.hwnd;
    expect([pick([]), pick([1]), pick([1, 2])]).toEqual([1, 2, 1]);
  });
});

describe("terminal: Windows tự nói console thuộc cửa sổ nào", () => {
  it("cửa sổ chủ của console thắng thứ tự z và tiêu đề", () => {
    const wins = [w(1, 200, "proj", "windowsterminal.exe"), w(2, 200, "pwsh", "windowsterminal.exe")];
    const r = ok(pickWindow(input(wins, { chain: [100, 200], console: { hwnd: 2, title: "x" } })));
    expect(r).toMatchObject({ how: "console", ambiguous: false });
    expect(r.win.hwnd).toBe(2);
  });
  it("cửa sổ chủ không phải terminal/IDE đang hiện thì không dùng", () => {
    const wins = [w(1, 200, "pwsh", "windowsterminal.exe")];
    expect(ok(pickWindow(input(wins, { chain: [100, 200], console: { hwnd: 999, title: "" } }))).win.hwnd).toBe(1);
  });
  it("tab: tiêu đề console khớp nguyên văn, bỏ qua ký hiệu xoay ở đầu; trùng nhau thì không đoán", () => {
    const t = (...n: string[]) => n.map((name, index) => ({ index, name, selected: false }));
    expect(pickTab(t("⠂ Sửa lỗi", "✳ Viết test", "proj"), { consoleTitle: "✳ Sửa lỗi", projectName: "proj" })).toMatchObject({ index: 0, how: "console" });
    expect(pickTab(t("claude", "claude"), { consoleTitle: "claude" })).toBeNull();
  });
  it("đọc console từ kết quả liệt kê, dữ liệu lạ thì bỏ", () => {
    expect(parseWindowDump('{"alive":true,"chain":[1],"wins":[],"con":{"h":5,"t":"a"}}')?.console).toEqual({ hwnd: 5, title: "a" });
    expect(parseWindowDump('{"alive":true,"chain":[1],"wins":[],"con":{"h":"x"}}')?.console).toBeUndefined();
  });
});

describe("WindowMemory", () => {
  const fg = (hwnd: number, exe = "code") => ({ hwnd, pid: 50, exe });
  it("nhớ cửa sổ thấy nhiều nhất, hòa thì mới nhất; chỉ nhớ nơi chạy được agent", () => {
    const m = new WindowMemory();
    m.observe("s", fg(1)); m.observe("s", fg(1)); m.observe("s", fg(2));
    expect(m.of("s").map((x) => x.hwnd)).toEqual([1, 2]);
    m.observe("s", fg(2));
    expect(m.of("s")[0]!.hwnd).toBe(2);
    m.observe("t", fg(9, "chrome"));
    expect(m.of("t")).toEqual([]);
  });
  it("có trần số phiên", () => {
    const m = new WindowMemory(2);
    for (const s of ["a", "b", "c"]) m.observe(s, fg(1));
    expect(m.of("a")).toEqual([]);
    expect(m.of("c")).toHaveLength(1);
  });
});

describe("thư mục đang mở trong VS Code", () => {
  it("đọc storage.json: thư mục, workspace nhiều gốc, bỏ cửa sổ rỗng và URI từ xa", () => {
    const raw = JSON.stringify({ windowsState: { lastActiveWindow: { folder: "file:///d%3A/Code/A" }, openedWindows: [{ folder: "file:///d%3A/Code/A" }, { backupPath: "x" }, { folder: "vscode-remote://wsl/home" }, { workspaceIdentifier: { configURIPath: "file:///c%3A/w/Nh%C3%B3m.code-workspace" } }] } });
    expect(parseIdeFolders(raw)).toEqual(["d:\\Code\\A", "c:\\w\\Nhóm.code-workspace"]);
    expect(parseIdeFolders("hỏng")).toEqual([]);
  });
  it("workspace chứa cwd: tiền tố dài nhất, theo ranh giới thư mục", () => {
    expect(workspaceOf("D:\\Code\\A\\b\\c", ["d:\\Code\\A", "d:\\Code\\A\\b"])).toBe("d:\\Code\\A\\b");
    expect(workspaceOf("D:\\Code\\AB", ["d:\\Code\\A"])).toBeUndefined();
  });
});
