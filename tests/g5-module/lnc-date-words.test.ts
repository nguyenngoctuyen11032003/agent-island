import { describe, expect, it } from "vitest";
import { parseEventDraft } from "../../src/core/lnc-parse";

// E-L1: "Mai" (tên người), "nay" (chữ chung chung) không phải ngày. L2: d/m hay m/d theo ngôn ngữ giao diện, và nói rõ.
const NOW = new Date(2026, 11, 16, 10, 0, 0); // Thứ Tư 16/12/2026
const TODAY = "2026-12-16", TOMORROW = "2026-12-17";

describe("E-L1: Mai / nay", () => {
  it("'mai' viết thường là ngày mai (như cũ)", () => {
    expect(parseEventDraft("họp nhóm mai 9h", NOW)).toMatchObject({ date: TOMORROW, time: "09:00", title: "họp nhóm" });
    expect(parseEventDraft("họp nhóm 9h mai", NOW).date).toBe(TOMORROW);
  });
  it("'Mai' là tên người ở giữa câu: không phải ngày", () => {
    const r = parseEventDraft("gặp Mai 11h", NOW);
    expect(r.title).toContain("Mai");
    expect(r.date).toBe(TODAY); // chỉ có giờ (chưa qua) → hôm nay; đọc nhầm "Mai" thành ngày thì ra TOMORROW
  });
  it("'Mai Linh', 'chị mai', 'với mai': tên, không phải ngày", () => {
    expect(parseEventDraft("Mai Linh họp 11h", NOW)).toMatchObject({ date: TODAY });
    expect(parseEventDraft("Mai Linh họp 9h", NOW).title).toContain("Mai Linh");
    expect(parseEventDraft("họp với chị mai 11h", NOW)).toMatchObject({ date: TODAY });
    expect(parseEventDraft("cafe với mai 20/12 9h", NOW).date).toBe("2026-12-20");
  });
  it("'Mai' đầu câu, theo sau là chữ thường hoặc giờ: vẫn là ngày mai (bàn phím tự viết hoa)", () => {
    expect(parseEventDraft("Mai họp nhóm 9h", NOW)).toMatchObject({ date: TOMORROW, time: "09:00", title: "họp nhóm" });
    expect(parseEventDraft("Mai 9h họp", NOW).date).toBe(TOMORROW);
  });
  it("'nay' đứng riêng không phải ngày; 'hôm nay' vẫn là ngày", () => {
    const r = parseEventDraft("gặp anh Nay 3pm 20/12", NOW);
    expect(r.date).toBe("2026-12-20");
    expect(r.title).toContain("Nay");
    expect(parseEventDraft("hiện nay họp 3pm 20/12", NOW).date).toBe("2026-12-20");
    expect(parseEventDraft("họp hôm nay 3pm", NOW).date).toBe(TODAY);
    expect(parseEventDraft("họp today 3pm", NOW).date).toBe(TODAY);
  });
});

describe("L2: d/m hay m/d", () => {
  it("giao diện tiếng Việt: 3/4 = ngày 3 tháng 4; không nhập nhằng thì không cờ", () => {
    expect(parseEventDraft("họp 3/4 9h", NOW, { lang: "vi" })).toMatchObject({ date: "2027-04-03", dateOrder: "dm", dateAmbiguous: true });
    expect(parseEventDraft("họp 13/4 9h", NOW, { lang: "vi" })).toMatchObject({ date: "2027-04-13", dateAmbiguous: false });
    expect(parseEventDraft("họp 5/5 9h", NOW, { lang: "vi" }).dateAmbiguous).toBe(false);
  });
  it("giao diện tiếng Anh: 3/4 = March 4 (m/d), có cờ nhập nhằng", () => {
    expect(parseEventDraft("meeting 3/4 9h", NOW, { lang: "en" })).toMatchObject({ date: "2027-03-04", dateOrder: "md", dateAmbiguous: true });
  });
  it("chỉ một thứ tự hợp lệ thì dùng thứ tự đó bất kể ngôn ngữ (4/13 en = Apr 13; 13/4 en = 13 Apr)", () => {
    expect(parseEventDraft("meeting 4/13 9h", NOW, { lang: "en" })).toMatchObject({ date: "2027-04-13", dateOrder: "md", dateAmbiguous: false });
    expect(parseEventDraft("meeting 13/4 9h", NOW, { lang: "en" })).toMatchObject({ date: "2027-04-13", dateOrder: "dm", dateAmbiguous: false });
    expect(parseEventDraft("họp 4/13 9h", NOW, { lang: "vi" })).toMatchObject({ date: "2027-04-13", dateOrder: "md" });
  });
  it("mặc định (không truyền lang) giữ hành vi cũ: d/m", () => {
    expect(parseEventDraft("họp 3/4 9h", NOW).date).toBe("2027-04-03");
  });
  it("ngày có năm", () => {
    expect(parseEventDraft("họp 3/4/2027 9h", NOW, { lang: "en" }).date).toBe("2027-03-04");
    expect(parseEventDraft("họp 3/4/2027 9h", NOW, { lang: "vi" }).date).toBe("2027-04-03");
  });
});

// L3: ghi tần suất launcher không được flush đĩa mỗi lần chạy (Frecency đã debounce).
describe("L3: frecency không flush mỗi lần record", () => {
  it("record() không gọi flush; ghi một lần sau debounce", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/main/features/lnc.ts", "utf8");
    expect(/record:\s*\(k\)\s*=>\s*\{[^}]*flush/.test(src)).toBe(false);
    expect(src).toContain("record: (k) => frecency.record(k)");
  });
});
