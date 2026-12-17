import { describe, expect, it } from "vitest";
import { LA_LIMITS } from "../../src/core/m9-types";
import { cleanText, dayNumber, parseDay, todayIn } from "../../src/core/lai-jira-text";
import { mapJiraIssues } from "../../src/core/lai-jira-map";
import { INLINE_LINEAR_SAMPLE } from "./linear-sample";
import { inspectLinear, mapLinearIssues } from "../../src/core/lai-linear-map";
import { JIRA_SAMPLE, violations } from "./helpers";

// 10/06/2026 09:00 theo giờ UTC+7 (= 02:00 UTC)
const NOW = Date.UTC(2026, 5, 10, 2, 0, 0);

describe("văn bản/ngày", () => {
  it("cleanText bỏ ký tự điều khiển/đổi chiều, gộp khoảng trắng, cắt theo code point", () => {
    expect(cleanText("a\u0000b\u202Ec\n\td", 50)).toBe("a b c d");
    expect(cleanText("x".repeat(500), 10)).toBe("xxxxxxxxx…");
    expect(Array.from(cleanText("😀".repeat(100), 5))).toHaveLength(5);
    expect(cleanText(123, 10)).toBe("");
    expect(cleanText({}, 10)).toBe("");
  });
  it("parseDay kiểm lịch", () => {
    expect(parseDay("2026-06-10")).toBe("2026-06-10");
    expect(parseDay("2026-06-10T12:00:00.000+0700")).toBe("2026-06-10");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("10/06/2026")).toBeNull();
    expect(parseDay(null)).toBeNull();
    expect(parseDay(20260610)).toBeNull();
    expect(dayNumber("2026-06-11") - dayNumber("2026-06-10")).toBe(1);
  });
  it("todayIn theo múi giờ", () => {
    expect(todayIn(NOW, 420)).toBe("2026-06-10");
    expect(todayIn(Date.UTC(2026, 5, 10, 20, 0, 0), 420)).toBe("2026-06-11");
    expect(todayIn(Date.UTC(2026, 5, 10, 20, 0, 0), 0)).toBe("2026-06-10");
    expect(todayIn(Date.UTC(2026, 5, 10, 2, 0, 0), -480)).toBe("2026-06-09");
  });
});

describe("mapJiraIssues", () => {
  it("mẫu: danh sách + cảnh báo, đúng ràng buộc", () => {
    const r = mapJiraIssues(JIRA_SAMPLE, NOW, 420, 600);
    expect(r.list).not.toBeNull();
    expect(r.list!.id).toBe("jira:assigned");
    expect(r.list!.kind).toBe("list");
    expect(r.list!.title).toBe("Jira: 3 việc");
    expect(r.list!.privacy).toBe("private");
    expect(r.list!.expiresIn).toBe(600);
    expect(r.list!.items!.map((i) => i.label)).toEqual(["ABC-12 Sửa lỗi đăng nhập", "ABC-7 Viết tài liệu", "ABC-30 Không có hạn"]);
    expect(r.list!.items![0]!.value).toBe("hôm nay");
    expect(r.list!.items![1]!.value).toBe("12/06");
    expect(r.list!.items![2]!.value).toBeUndefined();
    expect(r.due!.id).toBe("jira:due");
    expect(r.due!.kind).toBe("alert");
    expect(r.due!.title).toBe("1 việc đến hạn hôm nay");
    expect(r.due!.tone).toBe("warn");
    expect(r.due!.privacy).toBe("private");
    expect(violations(r.list!)).toEqual([]);
    expect(violations(r.due!)).toEqual([]);
  });
  it("quá hạn → danger, đếm riêng; có hạn lên trước", () => {
    const j = { issues: [
      { key: "A-1", fields: { summary: "không hạn" } },
      { key: "A-2", fields: { summary: "mai", duedate: "2026-06-11" } },
      { key: "A-3", fields: { summary: "trễ", duedate: "2026-06-08" } },
      { key: "A-4", fields: { summary: "nay", duedate: "2026-06-10" } },
    ] };
    const r = mapJiraIssues(j, NOW, 420);
    expect(r.list!.items!.map((i) => i.label.split(" ")[0])).toEqual(["A-3", "A-4", "A-2", "A-1"]);
    expect(r.list!.items![0]!.value).toBe("quá hạn 2 ngày");
    expect(r.list!.items![2]!.value).toBe("ngày mai");
    expect(r.list!.tone).toBe("danger");
    expect(r.list!.subtitle).toBe("1 quá hạn · 1 hôm nay");
    expect(r.due!.title).toBe("1 việc quá hạn, 1 đến hạn hôm nay");
    expect(r.due!.tone).toBe("danger");
    expect(r.due!.subtitle).toBe("A-3 trễ");
  });
  it("không có việc đến hạn → không có alert; không có việc → null cả hai", () => {
    const r = mapJiraIssues({ issues: [{ key: "A-1", fields: { summary: "x", duedate: "2026-07-01" } }] }, NOW, 420);
    expect(r.due).toBeNull();
    expect(r.list!.tone).toBe("info");
    expect(mapJiraIssues({ issues: [] }, NOW, 420)).toEqual({ list: null, due: null });
  });
  it("múi giờ quyết định 'hôm nay'", () => {
    const j = { issues: [{ key: "A-1", fields: { summary: "x", duedate: "2026-06-10" } }] };
    const late = Date.UTC(2026, 5, 10, 20, 0, 0); // 11/06 03:00 UTC+7, 10/06 20:00 UTC
    expect(mapJiraIssues(j, late, 0).due!.title).toBe("1 việc đến hạn hôm nay");
    expect(mapJiraIssues(j, late, 420).due!.title).toBe("1 việc quá hạn");
  });
  it("tối đa 8 dòng, 'N+' khi còn trang sau", () => {
    const issues = Array.from({ length: 20 }, (_, i) => ({ key: `P-${i + 1}`, fields: { summary: `việc ${i}`, duedate: "2026-07-01" } }));
    const r = mapJiraIssues({ issues, nextPageToken: "abc" }, NOW, 420);
    expect(r.list!.items).toHaveLength(LA_LIMITS.maxListItems);
    expect(r.list!.title).toBe("Jira: 20+ việc");
    expect(violations(r.list!)).toEqual([]);
  });
  it("tiêu đề cực dài / ký tự điều khiển / __proto__ / HTML vẫn hợp lệ và là văn bản thuần", () => {
    const evil = "\u0000\u0007\u202E<script>alert(1)</script>" + "Ư".repeat(5000);
    const j = JSON.parse('{"issues":[{"key":"__proto__","fields":{"summary":"__proto__","duedate":"2026-06-10"},"__proto__":{"polluted":true}},{"key":"X-1","fields":{"summary":' + JSON.stringify(evil) + ',"duedate":"2026-06-09"}}],"__proto__":{"issues":[]}}');
    const r = mapJiraIssues(j, NOW, 420);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(r.list).not.toBeNull();
    for (const a of [r.list!, r.due!]) { expect(violations(a.kind === "list" ? { ...a, items: a.items!.map((i) => ({ ...i, label: i.label.replace(/[<>]/g, "") })) } : a)).toEqual([]); expect(JSON.stringify(a)).not.toContain("\u0000"); }
    for (const it of r.list!.items!) expect(Array.from(it.label).length).toBeLessThanOrEqual(60);
  });
  it("kích thước ≤ 4 KB kể cả ký tự 4 byte", () => {
    const issues = Array.from({ length: 8 }, (_, i) => ({ key: `K${"9".repeat(15)}-${i}`, fields: { summary: "😀".repeat(300), duedate: "2026-06-01" } }));
    const r = mapJiraIssues({ issues }, NOW, 420);
    expect(Buffer.byteLength(JSON.stringify(r.list), "utf8")).toBeLessThanOrEqual(LA_LIMITS.maxActivityBytes);
    expect(Buffer.byteLength(JSON.stringify(r.due), "utf8")).toBeLessThanOrEqual(LA_LIMITS.maxActivityBytes);
  });
  it("chịu JSON lạ/thiếu trường", () => {
    for (const j of [null, undefined, 1, "x", [], {}, { issues: "no" }, { issues: [null, 1, "x", [], {}, { key: 5 }, { key: "A-1" }, { key: "A-2", fields: "bad" }, { key: "A-3", fields: { summary: 5, duedate: {} } }] }]) {
      expect(() => mapJiraIssues(j, NOW, 420)).not.toThrow();
    }
    const r = mapJiraIssues({ issues: [{ key: "A-1" }] }, NOW, 420);
    expect(r.list!.items![0]!.label).toBe("A-1");
    expect(mapJiraIssues({ issues: [{ key: "A-1" }] }, NOW, Number.NaN).list).not.toBeNull();
  });
  it("expiresIn kẹp 1..86400", () => {
    const j = { issues: [{ key: "A-1" }] };
    expect(mapJiraIssues(j, NOW, 420, 0).list!.expiresIn).toBe(1);
    expect(mapJiraIssues(j, NOW, 420, 10 ** 9).list!.expiresIn).toBe(86_400);
    expect(mapJiraIssues(j, NOW, 420, Number.NaN).list!.expiresIn).toBe(600);
  });
});

describe("mapLinearIssues", () => {
  it("mẫu GraphQL", () => {
    const r = mapLinearIssues(INLINE_LINEAR_SAMPLE, NOW, 420, 600);
    expect(r.list!.id).toBe("linear:assigned");
    expect(r.list!.title).toBe("Linear: 3 việc");
    expect(r.list!.items![0]!.label).toBe("ENG-5 Sửa đồng bộ");
    expect(r.list!.items![0]!.value).toBe("quá hạn 1 ngày");
    expect(r.due!.id).toBe("linear:due");
    expect(r.due!.tone).toBe("danger");
    expect(r.list!.privacy).toBe("private");
    expect(violations(r.list!)).toEqual([]);
    expect(violations(r.due!)).toEqual([]);
  });
  it("hasNextPage → N+, JSON lạ không ném", () => {
    const j = { data: { viewer: { assignedIssues: { nodes: [{ identifier: "E-1", title: "x" }], pageInfo: { hasNextPage: true } } } } };
    expect(mapLinearIssues(j, NOW, 420).list!.title).toBe("Linear: 1+ việc");
    for (const x of [null, 1, {}, { data: null }, { data: { viewer: null } }, { data: { viewer: { assignedIssues: { nodes: "x" } } } }, { data: { viewer: { assignedIssues: { nodes: [null, 3, { identifier: 1 }] } } } }]) {
      expect(mapLinearIssues(x, NOW, 420)).toEqual({ list: null, due: null });
    }
  });
  it("inspectLinear phân loại lỗi, không đọc nội dung thông báo", () => {
    expect(inspectLinear({ data: {} })).toBe("ok");
    expect(inspectLinear({ errors: [{ message: "x", extensions: { type: "authentication error" } }] })).toBe("auth");
    expect(inspectLinear({ errors: [{ extensions: { code: "FORBIDDEN" } }] })).toBe("auth");
    expect(inspectLinear({ errors: [{ extensions: { code: "RATELIMITED" } }] })).toBe("ratelimit");
    expect(inspectLinear({ errors: [{ message: "bad query" }] })).toBe("fatal");
    expect(inspectLinear({ data: { viewer: {} }, errors: [{ message: "partial" }] })).toBe("ok");
  });
});
