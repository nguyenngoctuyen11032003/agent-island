import { describe, expect, it } from "vitest";
import { DEFAULT_SAFE_COMMANDS } from "../../src/core/agent-types";
import {
  describeRule, dangerList, effectiveList, expiryChoices, expiryText, fmtDuration, formatTime, isDueForReview, mergeLogSettings, mergeSafeList, resultTone, ruleName, sortRules, usesText, validateSafeEntry,
  MAX_SAFE_ENTRIES, RESULT_KEY, BY_KEY, DANGER_KEY, RESULTS,
} from "../../src/renderer/perm/model";
import { DAY, mkRule, NOW, tp } from "./ui-helpers";

const t = tp("vi");
const te = tp("en");

describe("fmtDuration", () => {
  it("chọn đơn vị lớn nhất, làm tròn xuống", () => {
    expect(fmtDuration(10_000, t)).toBe("dưới 1 phút");
    expect(fmtDuration(35 * 60_000, t)).toBe("35 phút");
    expect(fmtDuration(3.9 * 3_600_000, t)).toBe("3 giờ");
    expect(fmtDuration(2.5 * DAY, t)).toBe("2 ngày");
    expect(fmtDuration(-5, t)).toBe("dưới 1 phút");
    expect(fmtDuration(90 * 60_000, te)).toBe("1 h");
  });
});

describe("mô tả quy tắc", () => {
  it("lệnh khớp tiền tố / khớp đúng / mục tiêu của công cụ tệp / phạm vi rộng", () => {
    expect(describeRule(mkRule({ id: "a" }), t).scope).toContain("bắt đầu bằng: npm test");
    expect(describeRule(mkRule({ id: "a", scope: { kind: "command", tool: "Bash", command: "ls", match: "exact", dir: "C:\\p" } }), t).scope).toBe("Đúng lệnh: ls");
    expect(describeRule(mkRule({ id: "a", scope: { kind: "command", tool: "Edit", command: "C:\\p\\a.ts", match: "exact", dir: "C:\\p" } }), t).scope).toBe("Đúng mục: C:\\p\\a.ts");
    expect(describeRule(mkRule({ id: "a", scope: { kind: "tool-project", tool: "Edit", dir: "C:\\p" } }), t).scope).toContain("Edit");
    expect(describeRule(mkRule({ id: "a", scope: { kind: "tool-dir", tool: "Read", dir: "C:\\p" } }), te).scope).toContain("Read");
  });
  it("agent: mọi agent / chỉ một agent", () => {
    expect(describeRule(mkRule({ id: "a", agent: "any" }), t).agent).toBe("Mọi agent");
    expect(describeRule(mkRule({ id: "a", agent: "codex" }), t).agent).toBe("Agent: codex");
  });
  it("ruleName", () => {
    expect(ruleName(mkRule({ id: "a" }))).toBe("Bash: npm test");
    expect(ruleName(mkRule({ id: "a", scope: { kind: "tool-dir", tool: "Read", dir: "C:\\p" } }))).toBe("Read (dir)");
  });
});

describe("hạn và số lần dùng", () => {
  it("expiryText", () => {
    expect(expiryText(mkRule({ id: "a" }), NOW, t)).toBe("Vĩnh viễn");
    expect(expiryText(mkRule({ id: "a", expiry: "session", sessionId: "s" }), NOW, t)).toContain("phiên");
    expect(expiryText(mkRule({ id: "a", expiry: "1h", expiresAt: NOW + 35 * 60_000 }), NOW, t)).toBe("Còn 35 phút");
    expect(expiryText(mkRule({ id: "a", expiry: "1h", expiresAt: NOW - 1 }), NOW, t)).toBe("Đã hết hạn");
    expect(expiryText(mkRule({ id: "a", expiry: "1d" }), NOW, t)).toBe("Đã hết hạn");
  });
  it("usesText", () => {
    expect(usesText(mkRule({ id: "a", uses: 0 }), NOW, t)).toBe("Chưa dùng lần nào");
    expect(usesText(mkRule({ id: "a", uses: 3 }), NOW, t)).toBe("Đã tự duyệt 3 lần");
    expect(usesText(mkRule({ id: "a", uses: 3, lastUsedAt: NOW - 2 * 3_600_000 }), NOW, t)).toBe("Đã tự duyệt 3 lần, lần cuối 2 giờ trước");
  });
  it("expiryChoices: 'Phiên này' chỉ khi quy tắc biết phiên", () => {
    expect(expiryChoices(mkRule({ id: "a" }))).toEqual(["1h", "1d", "forever"]);
    expect(expiryChoices(mkRule({ id: "a", sessionId: "s" }))).toEqual(["session", "1h", "1d", "forever"]);
  });
});

describe("xem lại và sắp xếp", () => {
  it("isDueForReview chỉ với quy tắc vĩnh viễn đã quá remindAt", () => {
    expect(isDueForReview(mkRule({ id: "a", remindAt: NOW }), NOW)).toBe(true);
    expect(isDueForReview(mkRule({ id: "a", remindAt: NOW + 1 }), NOW)).toBe(false);
    expect(isDueForReview(mkRule({ id: "a", expiry: "1d", remindAt: NOW - 5 }), NOW)).toBe(false);
  });
  it("cần xem lại lên đầu, mới nhất trước, hết hạn xuống cuối", () => {
    const due = mkRule({ id: "due", createdAt: NOW - 100 * DAY, remindAt: NOW - DAY });
    const fresh = mkRule({ id: "fresh", createdAt: NOW - 1 });
    const old = mkRule({ id: "old", createdAt: NOW - 5 * DAY });
    const dead = mkRule({ id: "dead", createdAt: NOW, expiry: "1h", expiresAt: NOW - 10 });
    expect(sortRules([dead, old, fresh, due], NOW).map((r) => r.id)).toEqual(["due", "fresh", "old", "dead"]);
  });
  it("không sửa mảng đầu vào", () => {
    const a = [mkRule({ id: "x", createdAt: 1 }), mkRule({ id: "y", createdAt: 2 })];
    sortRules(a, NOW);
    expect(a.map((r) => r.id)).toEqual(["x", "y"]);
  });
});

describe("validateSafeEntry", () => {
  const ok = (s: string, ex: string[] = []) => validateSafeEntry(s, ex);
  it("chấp nhận lệnh đơn giản và chuẩn hóa khoảng trắng", () => {
    expect(ok("  git   status ")).toEqual({ ok: true, value: "git status" });
    expect(ok("npm test")).toMatchObject({ ok: true });
  });
  it.each([
    ["", "safeErrEmpty"], ["   ", "safeErrEmpty"],
    ["x".repeat(61), "safeErrLong"],
    ["ls; rm -rf /", "safeErrOps"], ["ls | sh", "safeErrOps"], ["echo $(id)", "safeErrOps"], ["ls > out", "safeErrOps"], ["a && b", "safeErrOps"], ["`id`", "safeErrOps"],
    ["rm", "safeErrSensitive"], ["curl", "safeErrSensitive"], ["git push", "safeErrSensitive"], ["npm install", "safeErrSensitive"], ["node", "safeErrSensitive"], ["python", "safeErrSensitive"],
  ])("từ chối %j → %s", (s, err) => { expect(ok(s as string)).toEqual({ ok: false, error: err }); });
  it("từ chối lệnh nguy hiểm", () => {
    expect(ok("rm -rf /")).toMatchObject({ ok: false });
    expect(ok("git push --force")).toMatchObject({ ok: false });
  });
  it("từ chối trùng (không phân biệt hoa thường/khoảng trắng)", () => {
    expect(ok("Git  Status", ["git status"])).toEqual({ ok: false, error: "safeErrDup" });
  });
  it("từ chối khi danh sách đầy", () => {
    const full = Array.from({ length: MAX_SAFE_ENTRIES }, (_, i) => `cmd${i}`);
    expect(ok("pwd", full)).toEqual({ ok: false, error: "safeFull" });
    expect(ok("pwd", full.slice(1))).toMatchObject({ ok: true });
  });
});

describe("danh sách lệnh an toàn hiệu lực và gộp cài đặt", () => {
  it("trống → mặc định (isDefault)", () => {
    const e = effectiveList({ enabled: false, commands: [] });
    expect(e.isDefault).toBe(true);
    expect(e.list).toEqual([...DEFAULT_SAFE_COMMANDS]);
    expect(e.list).not.toBe(DEFAULT_SAFE_COMMANDS as unknown);
  });
  it("của người dùng thì dùng của họ", () => { expect(effectiveList({ enabled: true, commands: ["pwd"] })).toEqual({ list: ["pwd"], isDefault: false }); });
  it("mergeSafeList: mặc định TẮT; dữ liệu lạ không ném", () => {
    expect(mergeSafeList(undefined)).toEqual({ enabled: false, commands: [] });
    expect(mergeSafeList(null)).toEqual({ enabled: false, commands: [] });
    expect(mergeSafeList("x")).toEqual({ enabled: false, commands: [] });
    expect(mergeSafeList({ enabled: "yes", commands: "ls" })).toEqual({ enabled: false, commands: [] });
    expect(mergeSafeList({ enabled: true, commands: ["  ls  -la ", 5, "", null, "pwd"] })).toEqual({ enabled: true, commands: ["ls -la", "pwd"] });
    expect(mergeSafeList({ commands: Array.from({ length: 500 }, (_, i) => `c${i}`) }).commands).toHaveLength(MAX_SAFE_ENTRIES);
  });
  it("mergeLogSettings: mặc định bật/30 ngày; kẹp 1..365", () => {
    expect(mergeLogSettings(undefined)).toEqual({ enabled: true, keepDays: 30 });
    expect(mergeLogSettings({ enabled: false, keepDays: 7.4 })).toEqual({ enabled: false, keepDays: 7 });
    expect(mergeLogSettings({ keepDays: 0 }).keepDays).toBe(1);
    expect(mergeLogSettings({ keepDays: 99999 }).keepDays).toBe(365);
    expect(mergeLogSettings({ keepDays: NaN }).keepDays).toBe(30);
    expect(mergeLogSettings({ keepDays: "9" }).keepDays).toBe(30);
  });
});

describe("nhật ký: nhãn và giờ", () => {
  it("mọi kết quả/ai quyết/nhóm nguy hiểm đều có nhãn vi và en", () => {
    for (const [map, n] of [[RESULT_KEY, 8], [BY_KEY, 6], [DANGER_KEY, 10]] as const) {
      expect(Object.keys(map)).toHaveLength(n);
      for (const k of Object.values(map)) { expect(t(k)).not.toBe(k); expect(te(k)).not.toBe(k); }
    }
    expect(RESULTS).toHaveLength(8);
  });
  it("resultTone: chữ + màu, không chỉ màu", () => {
    expect(resultTone("allow")).toBe("ok");
    expect(resultTone("deny")).toBe("bad");
    expect(resultTone("auto-rule")).toBe("auto");
    expect(resultTone("auto-safe")).toBe("auto");
    expect(resultTone("expired")).toBe("neutral");
  });
  it("dangerList nối tên nhóm", () => { expect(dangerList(["mass-delete", "force-push"], t)).toBe("Xóa hàng loạt, Ghi đè lịch sử"); });
  it("formatTime không ném và khác nhau theo thời điểm", () => {
    expect(formatTime(NOW, "vi")).toMatch(/\d/);
    expect(formatTime(NOW, "en")).not.toBe(formatTime(NOW + 1000, "en"));
    expect(typeof formatTime(Number.NaN, "vi")).toBe("string");
  });
});
