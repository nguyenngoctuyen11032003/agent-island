import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ BrowserWindow: class {}, clipboard: {}, screen: {}, shell: {} }));
import { buildResults } from "../src/main/launcher";
import { makeEntry, searchEntries } from "../src/main/launcher-index";

const e = (_name: string, path: string, rank = 1) => makeEntry(path, rank);
const apps = [e("Google Chrome", "C:\\sm\\Google Chrome.lnk", 0), e("Visual Studio Code", "C:\\sm\\Visual Studio Code.lnk", 0), e("Notepad", "C:\\sm\\Notepad.lnk", 0)];
const files = [e("cat.jpg", "D:\\p\\cat.jpg"), e("holiday.png", "D:\\p\\holiday.png"), e("film.mp4", "D:\\v\\film.mp4"), e("chrome-notes.txt", "D:\\n\\chrome-notes.txt", 2), e("Báo cáo.docx", "D:\\d\\Báo cáo.docx")];
const deps = { apps, files, focusMinutes: 25, vi: true };

describe("buildResults", () => {
  it("phép tính đứng đầu và chép kết quả", () => {
    const r = buildResults("2+3*4", deps);
    expect(r.items[0]!.kind).toBe("calc");
    expect(r.actions[0]).toEqual({ t: "copy", text: "14" });
  });
  it("hẹn giờ, agent, web", () => {
    expect(buildResults("1h30", deps).actions[0]).toEqual({ t: "timer", minutes: 90, label: "1h30" });
    expect(buildResults("claude fix the tests", deps).actions[0]).toEqual({ t: "agent", agent: "claude", task: "fix the tests" });
    expect(buildResults("g mèo", deps).actions[0]).toEqual({ t: "web", url: "https://duckduckgo.com/?q=m%C3%A8o" });
  });
  it("tìm app trước file, luôn có tìm web ở cuối; app khớp đầu từ", () => {
    const r = buildResults("chrome", deps);
    expect(r.items[0]).toMatchObject({ kind: "app", title: "Google Chrome" });
    expect(r.items.map((i) => i.kind)).toEqual(["app", "file", "web"]);
    expect(r.actions[0]).toEqual({ t: "open", path: "C:\\sm\\Google Chrome.lnk" });
  });
  it("loại file: chỉ ảnh, lọc theo tên", () => {
    const names = (q: string) => buildResults(q, deps).items.filter((i) => i.kind === "file").map((i) => i.title);
    expect(names("images").sort()).toEqual(["cat.jpg", "holiday.png"]);
    expect(names("ảnh cat")).toEqual(["cat.jpg"]);
    expect(names("videos")).toEqual(["film.mp4"]);
  });
  it("khớp không dấu; rỗng thì không có gì", () => {
    expect(buildResults("bao cao", deps).items.some((i) => i.title === "Báo cáo.docx")).toBe(true);
    expect(buildResults("   ", deps).items).toEqual([]);
  });
  it("hành động chỉ chứa đường dẫn từ chỉ mục (renderer không đưa đường dẫn vào được)", () => {
    for (const a of buildResults("chrome", deps).actions) if (a.t === "open") expect([...apps, ...files].map((x) => x.path)).toContain(a.path);
  });
});

describe("searchEntries", () => {
  it("hạng thấp (thư mục người dùng) thắng khi bằng điểm", () => {
    const list = [e("", "X:\\a\\report.pdf", 2), e("", "C:\\Users\\Documents\\report.pdf", 1)];
    expect(searchEntries(list, "report")[0]!.path).toBe("C:\\Users\\Documents\\report.pdf");
  });
});
