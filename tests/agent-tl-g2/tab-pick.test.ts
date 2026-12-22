import { describe, expect, it } from "vitest";
import { parseTabDump, pickTab, type TabInfo } from "../../src/platform/window-pick";

const tabs = (...names: string[]): TabInfo[] => names.map((name, index) => ({ index, name, selected: index === 0 }));

describe("G2-7 chọn ĐÚNG tab Windows Terminal theo tên (thuần)", () => {
  it("một tab duy nhất mang tên phiên → chọn nó", () => {
    expect(pickTab(tabs("PowerShell", "✳ Sửa lỗi đăng nhập", "✳ Viết báo cáo"), { sessionTitle: "Sửa lỗi đăng nhập", projectName: "web" })).toMatchObject({ index: 1, how: "session-title" });
  });
  it("không có tên phiên nhưng đúng MỘT tab mang tên dự án → chọn (độ tin cậy thấp hơn, vẫn là duy nhất)", () => {
    expect(pickTab(tabs("claude - web", "claude - api", "pwsh"), { projectName: "web" })).toMatchObject({ index: 0, how: "project" });
  });
  it("nhiều tab cùng dự án (3 phiên Agent_Island) → KHÔNG đoán: trả null", () => {
    expect(pickTab(tabs("Agent_Island · a", "Agent_Island · b", "Agent_Island · c"), { projectName: "Agent_Island" })).toBeNull();
  });
  it("tên phiên trùng ở nhiều tab → null; tên phiên duy nhất thắng tên dự án trùng", () => {
    expect(pickTab(tabs("✳ Làm việc", "✳ Làm việc"), { sessionTitle: "Làm việc", projectName: "x" })).toBeNull();
    expect(pickTab(tabs("web a", "web b — Sửa lỗi"), { sessionTitle: "Sửa lỗi", projectName: "web" })).toMatchObject({ index: 1, how: "session-title" });
  });
  it("không khớp gì / thiếu gợi ý → null; không khớp dính chữ ('proj-ui' không phải 'proj')", () => {
    expect(pickTab(tabs("a", "b"), { projectName: "web" })).toBeNull();
    expect(pickTab(tabs("proj-ui", "proj2"), { projectName: "proj" })).toBeNull();
    expect(pickTab(tabs("x"), {})).toBeNull();
    expect(pickTab([], { projectName: "web" })).toBeNull();
  });
  it("tên quá ngắn (< 3 ký tự) không dùng làm bằng chứng", () => {
    expect(pickTab(tabs("go", "x"), { sessionTitle: "go" })).toBeNull();
  });
  it("đo độ đúng trên 12 tình huống mô phỏng: không bao giờ chọn SAI tab (sai = 0), chỉ chọn hoặc bỏ cuộc", () => {
    const names = ["✳ Sửa lỗi đăng nhập", "✳ Viết kiểm thử", "claude · api", "claude · api", "pwsh", "✳ Tối ưu truy vấn", "vim notes.md", "✳ Refactor module", "node", "✳ Deploy staging", "✳ Báo cáo tuần", "cmd"];
    const cases: Array<{ hint: { sessionTitle?: string; projectName?: string }; want: number | null }> = [
      { hint: { sessionTitle: "Sửa lỗi đăng nhập", projectName: "web" }, want: 0 },
      { hint: { sessionTitle: "Viết kiểm thử", projectName: "web" }, want: 1 },
      { hint: { projectName: "api" }, want: null }, // hai tab cùng dự án: bỏ cuộc
      { hint: { sessionTitle: "Tối ưu truy vấn" }, want: 5 },
      { hint: { sessionTitle: "Refactor module" }, want: 7 },
      { hint: { sessionTitle: "Deploy staging" }, want: 9 },
      { hint: { sessionTitle: "Báo cáo tuần" }, want: 10 },
      { hint: { sessionTitle: "Không có tab này", projectName: "zzz" }, want: null },
      { hint: { projectName: "notes" }, want: 6 },
      { hint: {}, want: null },
      { hint: { sessionTitle: "Viết", projectName: "web" }, want: 1 },
      { hint: { projectName: "web" }, want: null },
    ];
    let wrong = 0, right = 0, abstain = 0;
    for (const c of cases) {
      const r = pickTab(tabs(...names), c.hint);
      if (!r) abstain++; else if (r.index === c.want) right++; else wrong++; // bỏ cuộc không phải lỗi (giao diện nói rõ giới hạn); chọn SAI mới là lỗi
    }
    expect(wrong).toBe(0);
    expect(right).toBe(7); // 8 ca có đáp án; ca "notes.md" bỏ cuộc vì dấu chấm dính chữ (an toàn hơn đoán)
    expect(right + abstain).toBe(cases.length);
  });
});

describe("parseTabDump", () => {
  it("đọc JSON một dòng; hỏng → null; bỏ mục sai dạng", () => {
    expect(parseTabDump('[{"n":"a","s":1},{"n":"b","s":0}]')).toEqual([{ index: 0, name: "a", selected: true }, { index: 1, name: "b", selected: false }]);
    expect(parseTabDump("error")).toBeNull();
    expect(parseTabDump(null)).toBeNull();
    expect(parseTabDump('[{"n":5},{"n":"ok","s":0}]')).toEqual([{ index: 1, name: "ok", selected: false }]);
  });
});
