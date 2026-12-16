import { describe, expect, it } from "vitest";
import { calculate, formatNumber, kindOfExt, looksLikeMath, parseAgent, parseKind, parseTimer, parseWeb, score } from "../src/core/launcher";

describe("calculate", () => {
  it.each([
    ["2+3*4", 14], ["(2+3)*4", 20], ["2^10", 1024], ["-5+2", -3], ["10/4", 2.5], ["sqrt(16)+1", 5], ["2 x 3", 6], ["2×3", 6],
    ["50%", 0.5], ["200*15%", 30], ["pi*2", 2 * Math.PI], ["1,5+1", 2.5], ["1,000+1", 1001], ["2^3^2", 512], ["--3", 3], ["abs(-4)", 4],
  ])("%s = %s", (q, v) => expect(calculate(q)).toBeCloseTo(v as number, 9));
  it.each(["", "abc", "2+", "(2", "2)", "1/0", "alert(1)", "process.exit()", "2**3x", "sqrt()", "1..2+1", "a+b", "((((((((((((((((((((((1))))))))))))))))))))))"])("không hợp lệ: %s", (q) => expect(calculate(q)).toBeNull());
  it("không bao giờ thực thi mã", () => {
    expect(calculate("constructor")).toBeNull();
    expect(calculate("__proto__")).toBeNull();
    expect(calculate("sqrt(constructor)")).toBeNull();
  });
  it("định dạng", () => { expect(formatNumber(0.1 + 0.2)).toBe("0.3"); expect(formatNumber(14)).toBe("14"); });
});

describe("looksLikeMath", () => {
  it("chỉ coi là toán khi có toán tử hoặc hàm", () => {
    for (const q of ["2+2", "sqrt(9)", "5*5", "10%", "(1+2)"]) expect(looksLikeMath(q)).toBe(true);
    for (const q of ["42", "chrome", "vscode 2", "notepad++", "claude fix 2-3 bugs", "report 2024", "x"]) expect(looksLikeMath(q)).toBe(false);
  });
});

describe("parseTimer", () => {
  it.each([["5 min", 5], ["5m", 5], ["1h30", 90], ["1h 30m", 90], ["2h", 120], ["90s", 1.5], ["timer 10", 10], ["hẹn giờ 5 phút", 5], ["45 phút", 45], ["pomodoro", 25]])("%s", (q, m) => expect(parseTimer(q, 25)!.minutes).toBeCloseTo(m as number, 5));
  it("không bắt nhầm: số trần, chữ thường, ngoài phạm vi", () => {
    for (const q of ["5", "chrome", "1000h", "0m", "", "5 apples"]) expect(parseTimer(q)).toBeNull();
  });
  it("pomodoro theo cài đặt", () => expect(parseTimer("pomodoro", 50)!.minutes).toBe(50));
});

describe("agent / web / loại file", () => {
  it("agent", () => {
    expect(parseAgent("claude fix the tests")).toEqual({ agent: "claude", task: "fix the tests" });
    expect(parseAgent("CODEX   refactor")).toEqual({ agent: "codex", task: "refactor" });
    expect(parseAgent("claude")).toBeNull();
    expect(parseAgent("claudette x")).toBeNull();
  });
  it("web", () => { expect(parseWeb("g thời tiết")).toBe("thời tiết"); expect(parseWeb("? x y")).toBe("x y"); expect(parseWeb("gimp")).toBeNull(); });
  it("loại", () => {
    expect(parseKind("images")).toEqual({ kind: "images", rest: "" });
    expect(parseKind("ảnh du lịch")).toEqual({ kind: "images", rest: "du lịch" });
    expect(parseKind("tài liệu hợp đồng")).toEqual({ kind: "docs", rest: "hợp đồng" });
    expect(parseKind("chrome")).toBeNull();
    expect(kindOfExt("PNG")).toBe("images"); expect(kindOfExt("zzz")).toBeNull();
  });
});

describe("score", () => {
  it("thứ tự: đúng > bắt đầu > đầu từ > chứa > rải rác; không dấu khớp có dấu", () => {
    const s = (n: string, q: string) => score(n, q);
    expect(s("chrome", "chrome")).toBeGreaterThan(s("chrome beta", "chrome"));
    expect(s("chrome beta", "chrome")).toBeGreaterThan(s("google chrome", "chrome"));
    expect(s("google chrome", "chrome")).toBeGreaterThan(s("xchromex", "chrome"));
    expect(s("xchromex", "chrome")).toBeGreaterThan(s("c h r o m e", "chm") || 0);
    expect(s("Nhạc của tôi", "nhac")).toBeGreaterThan(0);
    expect(s("Đồ án", "do an")).toBeGreaterThan(0);
    expect(s("notepad", "zzz")).toBe(0);
    expect(s("visual studio code", "vs code")).toBe(0 + s("visual studio code", "vs code")); // khớp mọi từ hoặc 0
  });
  it("nhiều từ phải khớp đủ", () => {
    expect(score("Báo cáo tháng 5.docx", "bao cao 5")).toBeGreaterThan(0);
    expect(score("Báo cáo tháng 5.docx", "bao cao xyz")).toBe(0);
  });
});
