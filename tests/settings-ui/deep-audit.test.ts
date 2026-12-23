// Đợt rà sâu Cài đặt: câu báo khi nhập cấu hình, ô số, thanh nhảy trong trang, giảm chuyển động khi cuộn tới mục, nhãn nút đặt lại.
import { afterEach, describe, expect, it, vi } from "vitest";
import { importConfig } from "../../src/core/settings-export";
import { DEFAULTS } from "../../src/main/settings";
import { FRAGMENTS } from "../../src/main/settings-fragments";
import { importMessage, normalizeImportReport } from "../../src/renderer/settings-cfg";
import { st } from "../../src/renderer/settings-i18n";
import { commitNumber, currentSec } from "../../src/renderer/settings-model";
import { scrollToSec } from "../../src/renderer/settings-tabs/sec";

afterEach(() => { vi.unstubAllGlobals(); });

const env = { defaults: DEFAULTS as unknown as Record<string, unknown>, fragments: FRAGMENTS };
const report = (json: string) => normalizeImportReport(importConfig(json, structuredClone(DEFAULTS) as unknown as Record<string, unknown>, env));

describe("câu báo sau khi nhập cấu hình", () => {
  it("tệp không phải cấu hình của app: nói thẳng là sai tệp, không nói 'đã nhận 0 mục'", () => {
    expect(importMessage(report('{"hello":1}'), "vi")).toBe(st("vi", "backup.importWrong"));
    expect(importMessage(report('{"hello":1}'), "en")).toBe(st("en", "backup.importWrong"));
  });
  it("tệp do bản mới hơn xuất: bảo cập nhật app", () => {
    expect(importMessage(report('{"version":99,"data":{}}'), "vi")).toBe(st("vi", "backup.importNewer"));
  });
  it("mục bị bỏ kèm lý do bằng lời, không lộ mã nội bộ", () => {
    const r = report(JSON.stringify({ version: 1, data: { theme: "aurora", collapseSec: "x", assistantKey: "a", lạ: 1 } }));
    for (const l of ["vi", "en"] as const) {
      const m = importMessage(r, l);
      expect(m).toContain("collapseSec");
      expect(m).not.toMatch(/\((?:invalid|unknown|forbidden|sensitive|bad-format)\)/);
    }
    expect(importMessage(r, "vi")).toContain("giá trị không hợp lệ");
  });
  it("không bỏ mục nào thì không nói 'bỏ qua 0'", () => {
    const m = importMessage(report('{"version":1,"data":{"theme":"aurora","collapseSec":9}}'), "vi");
    expect(m).toContain("2"); expect(m).not.toContain("bỏ qua");
  });
});

describe("ô số: chỉ lưu khi người dùng đổi", () => {
  it("bấm vào rồi rời ra khi giá trị đang lưu nằm ngoài khoảng của ô (nhập từ tệp: 3600) thì không tự ghi đè", () => {
    expect(commitNumber("3600", 3600, 30, 1800)).toEqual({ text: "3600" });
  });
  it("gõ giá trị mới thì kẹp vào khoảng; trống hoặc không phải số thì về giá trị cũ", () => {
    expect(commitNumber("9999", 120, 30, 1800)).toEqual({ text: "1800", save: 1800 });
    expect(commitNumber("5", 120, 30, 1800)).toEqual({ text: "30", save: 30 });
    expect(commitNumber("45.6", 120, 30, 1800)).toEqual({ text: "46", save: 46 });
    expect(commitNumber("", 120, 30, 1800)).toEqual({ text: "120" });
    expect(commitNumber("abc", 120, 30, 1800)).toEqual({ text: "120" });
    expect(commitNumber("120", 120, 30, 1800)).toEqual({ text: "120" });
  });
});

describe("thanh nhảy trong trang: nút sáng là mục đang xem", () => {
  const marks = [{ id: "a", top: 300 }, { id: "b", top: 900 }, { id: "c", top: 1500 }];
  it("theo vị trí cuộn, không theo lần bấm cuối", () => {
    expect(currentSec(marks, 0, false)).toBe("");
    expect(currentSec(marks, 300, false)).toBe("a");
    expect(currentSec(marks, 899, false)).toBe("a");
    expect(currentSec(marks, 1000, false)).toBe("b");
  });
  it("cuộn hết trang: mục cuối (ngắn, không lên tới đầu được) sáng", () => {
    expect(currentSec(marks, 1000, true)).toBe("c");
    expect(currentSec([], 0, true)).toBe("");
  });
});

describe("cuộn tới mục tôn trọng cài đặt Hoạt ảnh của app", () => {
  const run = (setting: string | null, os: boolean) => {
    const root = { getAttribute: () => setting, dataset: { motion: setting ?? undefined } };
    vi.stubGlobal("CSS", { escape: (x: string) => x });
    vi.stubGlobal("matchMedia", () => ({ matches: os }));
    vi.stubGlobal("window", { matchMedia: () => ({ matches: os }) });
    vi.stubGlobal("document", { documentElement: root });
    vi.stubGlobal("getComputedStyle", () => ({ fontSize: "16px" }));
    const scrollTo = vi.fn();
    const mark = { getBoundingClientRect: () => ({ top: 500 }) };
    const pane = { querySelector: (q: string) => (q.startsWith("[data-sec") ? mark : null), getBoundingClientRect: () => ({ top: 0 }), scrollTop: 0, scrollTo };
    scrollToSec(pane as unknown as HTMLElement, "x");
    return scrollTo.mock.calls[0]![0].behavior;
  };
  it("Giảm thì nhảy thẳng; Đầy đủ thắng cài đặt của Windows; Theo Windows thì theo Windows", () => {
    expect(run("reduced", false)).toBe("auto");
    expect(run("full", true)).toBe("smooth");
    expect(run("system", true)).toBe("auto");
    expect(run(null, false)).toBe("smooth");
  });
});

describe("nút đặt lại trên trang gộp nhiều mục", () => {
  it("nhãn nêu tên mục, để không ai bấm nhầm khối", () => {
    expect(st("vi", "reset.block", { name: "Hộp thư" })).toContain("Hộp thư");
    expect(st("en", "reset.block", { name: "Inbox" })).toContain("Inbox");
  });
});
