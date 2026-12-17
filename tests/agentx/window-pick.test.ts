import { describe, expect, it } from "vitest";
import { MESSAGES, parseWindowDump, pickWindow, titleHas, type PickInput, type WinInfo } from "../../src/platform/window-pick";

let z = 0;
/** Cửa sổ giả; monitor khác nhau mô phỏng nhiều màn hình (hwnd/pid không phụ thuộc màn hình). */
const w = (hwnd: number, pid: number, title: string, exe: string, over: Partial<WinInfo> = {}): WinInfo => ({ hwnd, pid, title, exe, z: z++, monitor: 1, ...over });
const input = (windows: WinInfo[], over: Partial<PickInput> = {}): PickInput => ({ windows, chain: [], projectName: "proj", vscode: false, ...over });
const okWin = (r: ReturnType<typeof pickWindow>) => { if (!r.ok) throw new Error(`thất bại: ${r.reason}`); return r; };

describe("titleHas", () => {
  it("khớp tên dự án như từ nguyên, không phân biệt hoa thường", () => {
    expect(titleHas("● app.ts - Proj - Visual Studio Code", "proj")).toBe(true);
    expect(titleHas("C:\\code\\proj", "proj")).toBe(true);
    expect(titleHas("proj", "PROJ")).toBe(true);
  });
  it("không khớp khi dính vào chữ khác (proj-ui, myproj, proj2, proj.ts)", () => {
    for (const t of ["proj-ui - Visual Studio Code", "myproj", "proj2", "proj.ts - x"]) expect(titleHas(t, "proj")).toBe(false);
  });
  it("tên rỗng/quá ngắn/placeholder không khớp, ký tự đặc biệt không phá regex", () => {
    expect(titleHas("anything", "")).toBe(false);
    expect(titleHas("a b", "a")).toBe(false);
    expect(titleHas("x (không rõ)", "(không rõ)")).toBe(false);
    expect(titleHas("dự án [a+b] - Code", "[a+b]")).toBe(true); // ký tự đặc biệt được hiểu theo nghĩa đen
    expect(titleHas("aab", "[a+b]")).toBe(false);
    expect(() => titleHas("t", "a.*(")).not.toThrow();
  });
  it("tên có dấu tiếng Việt", () => { expect(titleHas("Cài đặt - Quản lý — Windows Terminal", "Quản lý")).toBe(true); });
});

describe("pickWindow: theo chuỗi tiến trình cha", () => {
  it("chọn cửa sổ của tổ tiên gần nhất (terminal), bỏ qua cửa sổ khác", () => {
    const wins = [w(1, 900, "Trình duyệt - proj", "chrome.exe"), w(2, 200, "pwsh", "windowsterminal.exe"), w(3, 300, "other", "windowsterminal.exe")];
    const r = okWin(pickWindow(input(wins, { chain: [100, 150, 200, 50], pid: 100, alive: true })));
    expect(r.win.hwnd).toBe(2);
    expect(r.how).toBe("pid-chain");
    expect(r.ambiguous).toBe(false);
  });
  it("nhiều cửa sổ Windows Terminal cùng một tiến trình: chọn cửa sổ có tên dự án trong tiêu đề", () => {
    const wins = [w(1, 200, "claude — other", "windowsterminal.exe", { monitor: 1 }), w(2, 200, "✳ proj", "windowsterminal.exe", { monitor: 2 }), w(3, 200, "pwsh", "windowsterminal.exe")];
    const r = okWin(pickWindow(input(wins, { chain: [100, 200] })));
    expect(r.win.hwnd).toBe(2);
    expect(r.win.monitor).toBe(2);
    expect(r.ambiguous).toBe(false);
  });
  it("không phân biệt được: lấy cửa sổ trên cùng và báo mơ hồ", () => {
    const wins = [w(1, 200, "pwsh", "windowsterminal.exe", { monitor: 2 }), w(2, 200, "pwsh", "windowsterminal.exe", { monitor: 1 })];
    const r = okWin(pickWindow(input(wins, { chain: [200] })));
    expect(r.win.hwnd).toBe(1); // z nhỏ hơn = trên cùng
    expect(r.ambiguous).toBe(true);
  });
  it("tên phiên (agent đặt) giúp phân biệt khi tên dự án không có trong tiêu đề", () => {
    const wins = [w(1, 200, "pwsh", "windowsterminal.exe"), w(2, 200, "✳ Sửa lỗi đăng nhập", "windowsterminal.exe")];
    expect(okWin(pickWindow(input(wins, { chain: [200], sessionTitle: "Sửa lỗi đăng nhập" }))).win.hwnd).toBe(2);
  });
  it("cửa sổ thu nhỏ vẫn được chọn (windows.ts sẽ khôi phục)", () => {
    const r = okWin(pickWindow(input([w(5, 200, "pwsh", "windowsterminal.exe", { minimized: true })], { chain: [200] })));
    expect(r.win.minimized).toBe(true);
  });
  it("đi tới Explorer (terminal đã đóng) KHÔNG được đưa cửa sổ Explorer lên thay", () => {
    const wins = [w(1, 700, "Tải xuống", "explorer.exe")];
    const r = pickWindow(input(wins, { chain: [100, 200, 700], pid: 100, alive: true }));
    expect(r).toMatchObject({ ok: false, reason: "not-found" });
  });
});

describe("pickWindow: VS Code và IDE", () => {
  it("một Code.exe nhiều cửa sổ: chọn đúng cửa sổ theo tên dự án", () => {
    const wins = [w(1, 50, "main.ts - other - Visual Studio Code", "code.exe"), w(2, 50, "● app.ts - proj - Visual Studio Code", "code.exe")];
    const r = okWin(pickWindow(input(wins, { vscode: true, chain: [50], pid: 10 })));
    expect(r.win.hwnd).toBe(2);
    expect(r.how).toBe("ide-title");
  });
  it("hai cửa sổ cùng dự án: ưu tiên cửa sổ thuộc chuỗi tiến trình, rồi trên cùng", () => {
    const wins = [w(1, 60, "proj - Visual Studio Code", "code.exe"), w(2, 50, "proj - Visual Studio Code", "code.exe")];
    expect(okWin(pickWindow(input(wins, { vscode: true, chain: [10, 50] }))).win.hwnd).toBe(2);
    const noChain = okWin(pickWindow(input(wins, { vscode: true })));
    expect(noChain.win.hwnd).toBe(1);
    expect(noChain.ambiguous).toBe(true);
  });
  it("Cursor/Windsurf/JetBrains cũng được nhận là IDE", () => {
    for (const exe of ["cursor.exe", "windsurf.exe", "idea64.exe"]) expect(okWin(pickWindow(input([w(1, 5, "proj – x", exe)], { vscode: true }))).win.hwnd).toBe(1);
  });
  it("phiên CLI chạy trong terminal tích hợp của VS Code: dò theo chuỗi tiến trình + tên dự án", () => {
    const wins = [w(1, 50, "a - other - Visual Studio Code", "code.exe"), w(2, 50, "b - proj - Visual Studio Code", "code.exe")];
    expect(okWin(pickWindow(input(wins, { chain: [10, 20, 50] }))).win.hwnd).toBe(2);
  });
  it("source vscode nhưng không có cửa sổ mang tên dự án: rơi về chuỗi tiến trình", () => {
    const wins = [w(1, 50, "x - Visual Studio Code", "code.exe")];
    expect(okWin(pickWindow(input(wins, { vscode: true, chain: [50] }))).how).toBe("pid-chain");
  });
});

describe("pickWindow: dự phòng theo tiêu đề", () => {
  it("không có PID nhưng có cửa sổ terminal mang tên dự án", () => {
    const r = okWin(pickWindow(input([w(1, 1, "✳ proj", "windowsterminal.exe")])));
    expect(r.how).toBe("title");
  });
  it("không bắt nhầm tab trình duyệt hay ứng dụng lạ có tên dự án", () => {
    const r = pickWindow(input([w(1, 1, "proj - GitHub - Google Chrome", "chrome.exe"), w(2, 2, "proj notes", "notepad.exe")]));
    expect(r.ok).toBe(false);
  });
});

describe("pickWindow: thất bại có lý do rõ", () => {
  it("tiến trình agent đã chết và không còn cửa sổ → closed", () => {
    const r = pickWindow(input([w(1, 9, "gì đó", "notepad.exe")], { chain: [100], pid: 100, alive: false }));
    expect(r).toEqual({ ok: false, reason: "closed", message: MESSAGES.closed });
    expect(MESSAGES.closed).toMatch(/đã đóng/);
  });
  it("tiến trình còn sống nhưng không thấy cửa sổ (ẩn trong khay) → not-found", () => {
    expect(pickWindow(input([], { chain: [100, 200], pid: 100, alive: true }))).toMatchObject({ ok: false, reason: "not-found", message: MESSAGES.notFound });
  });
  it("không biết PID và không có cửa sổ mang tên dự án → not-found với lời giải thích riêng", () => {
    expect(pickWindow(input([]))).toMatchObject({ ok: false, reason: "not-found", message: MESSAGES.noPid });
  });
  it("terminal đóng nhưng cửa sổ khác của dự án còn (title) → vẫn tìm được; chết hẳn thì closed", () => {
    expect(pickWindow(input([w(1, 7, "proj", "windowsterminal.exe")], { chain: [100], pid: 100, alive: false })).ok).toBe(true);
  });
});

describe("pickWindow: phiên từ xa (WSL/SSH)", () => {
  it("không dùng PID của máy khác: dù chuỗi tiến trình trùng PID với một cửa sổ lạ, vẫn không chọn nó", () => {
    const wins = [w(1, 4242, "Cửa sổ lạ có PID trùng", "notepad.exe")];
    const r = pickWindow(input(wins, { envLabel: "WSL: Ubuntu", chain: [4242], pid: 4242 }));
    expect(r).toMatchObject({ ok: false, reason: "remote", message: MESSAGES.remote });
    expect(MESSAGES.remote).toMatch(/WSL|SSH/);
  });
  it("VS Code Remote WSL: chọn cửa sổ có nhãn môi trường trong tiêu đề", () => {
    const wins = [w(1, 50, "a.ts - proj - Visual Studio Code", "code.exe"), w(2, 50, "a.ts - proj [WSL: Ubuntu] - Visual Studio Code", "code.exe")];
    const r = okWin(pickWindow(input(wins, { envLabel: "WSL: Ubuntu", vscode: true })));
    expect(r.win.hwnd).toBe(2);
  });
  it("terminal WSL có tên dự án trong tiêu đề → chọn được; không có → remote", () => {
    expect(okWin(pickWindow(input([w(1, 8, "user@host: ~/proj", "windowsterminal.exe")], { envLabel: "WSL: Ubuntu" }))).win.hwnd).toBe(1);
    expect(pickWindow(input([w(1, 8, "pwsh", "windowsterminal.exe")], { envLabel: "ssh: srv" })).ok).toBe(false);
  });
});

describe("parseWindowDump", () => {
  const dump = JSON.stringify({ alive: true, chain: [10, 4, 0, -3, "x"], wins: [{ h: 1, p: 4, t: "T\u00e0i", e: "code.exe", m: 1, z: 0, d: 65537 }, { h: "bad" }, { h: 2, p: 5, t: "B", e: "", m: 0, z: 1 }] });
  it("đọc dòng JSON từ PowerShell, bỏ phần tử hỏng", () => {
    const r = parseWindowDump(dump)!;
    expect(r.alive).toBe(true);
    expect(r.chain).toEqual([10, 4]);
    expect(r.windows).toEqual([{ hwnd: 1, pid: 4, title: "Tài", exe: "code.exe", minimized: true, z: 0, monitor: 65537 }, { hwnd: 2, pid: 5, title: "B", minimized: false, z: 1 }]);
  });
  it("rác / null / thiếu wins → null", () => {
    for (const x of [null, "", "error", "{}", "[]", "123", '{"wins":5}']) expect(parseWindowDump(x)).toBeNull();
  });
});
