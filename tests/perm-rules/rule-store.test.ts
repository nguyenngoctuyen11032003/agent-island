import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FOREVER_REMIND_DAYS, MAX_PERM_RULES } from "../../src/core/agent-types";
import { createRuleStore } from "../../src/main/permrules/rule-store";
import { realFs, type PermFs } from "../../src/main/permrules/fs";
import { clock, DAY, faultyFs, HOUR, NOW, rule, tmp, useTmpCleanup } from "./helpers";

useTmpCleanup();
const open = (dir: string, c = clock(), fs?: PermFs) => ({ c, store: createRuleStore({ file: join(dir, "perm-rules.json"), now: c, fs }) });
// M11: safe-fs thêm `<file>.bak` (bản trước) cạnh file chính; các kiểm tra "không để rác" nhắm vào .tmp/.corrupt nên bỏ .bak khỏi danh sách.
const files = (dir: string) => readdirSync(dir).filter((f) => !f.endsWith(".bak")).sort();

describe("rule-store: cơ bản và lưu bền", () => {
  it("thêm, liệt kê, thu hồi; mở lại đọc đúng", () => {
    const dir = tmp();
    const { store } = open(dir);
    expect(store.list()).toEqual([]);
    expect(store.add(rule({ id: "a" }))).toBe(true);
    expect(store.add(rule({ id: "b", expiry: "1h", expiresAt: NOW + HOUR, remindAt: undefined }))).toBe(true);
    expect(store.list().map((r) => r.id)).toEqual(["a", "b"]);
    const again = open(dir).store;
    expect(again.list().map((r) => r.id)).toEqual(["a", "b"]);
    expect(again.revoke("a")).toBe(true);
    expect(again.revoke("a")).toBe(false);
    expect(open(dir).store.list().map((r) => r.id)).toEqual(["b"]);
  });
  it("từ chối phần tử sai hình dạng và id trùng; list() trả bản sao", () => {
    const { store } = open(tmp());
    expect(store.add({ id: "x" } as never)).toBe(false);
    expect(store.add(rule({ id: "a" }))).toBe(true);
    expect(store.add(rule({ id: "a" }))).toBe(false);
    const l = store.list(); l[0]!.uses = 99; l[0]!.scope.dir = "Z:\\";
    expect(store.get("a")!.uses).toBe(0);
    expect(store.get("a")!.scope.dir).toBe("C:\\proj\\app");
    expect(store.get("nope")).toBeUndefined();
  });
  it("không lưu bí mật nào ngoài các trường của quy tắc (file chỉ có {v, rules})", () => {
    const dir = tmp();
    const { store } = open(dir);
    store.add(rule({ id: "a" }));
    const j = JSON.parse(readFileSync(join(dir, "perm-rules.json"), "utf8"));
    expect(Object.keys(j).sort()).toEqual(["rules", "v"]);
    expect(j.v).toBe(1);
  });
});

describe("rule-store: ghi nguyên tử", () => {
  it("không để lại file tạm; tạo thư mục cha nếu chưa có", () => {
    const dir = tmp();
    const c = clock();
    const store = createRuleStore({ file: join(dir, "sub", "deep", "perm-rules.json"), now: c });
    store.add(rule({ id: "a" }));
    expect(files(join(dir, "sub", "deep"))).toEqual(["perm-rules.json"]);
  });
  it("rename lỗi: file cũ còn nguyên, file tạm được dọn, không ném, bộ nhớ vẫn đúng, lastError báo", () => {
    const dir = tmp();
    const good = open(dir).store;
    good.add(rule({ id: "old" }));
    const before = readFileSync(join(dir, "perm-rules.json"), "utf8");
    const bad = createRuleStore({ file: join(dir, "perm-rules.json"), now: clock(), fs: faultyFs({ renameSync: () => true }) });
    expect(() => bad.add(rule({ id: "new" }))).not.toThrow();
    expect(bad.list().map((r) => r.id)).toEqual(["old", "new"]);
    expect(bad.lastError()).toMatch(/lỗi giả renameSync/);
    expect(readFileSync(join(dir, "perm-rules.json"), "utf8")).toBe(before);
    expect(files(dir)).toEqual(["perm-rules.json"]);
  });
  it("ghi dở (sập giữa chừng) không làm hỏng file chính", () => {
    const dir = tmp();
    open(dir).store.add(rule({ id: "old" }));
    const before = readFileSync(join(dir, "perm-rules.json"), "utf8");
    const crashy: PermFs = { ...realFs, writeFileSync: (p, d) => { realFs.writeFileSync(p, d.slice(0, 20)); throw new Error("sập giữa chừng"); } };
    const s = createRuleStore({ file: join(dir, "perm-rules.json"), now: clock(), fs: crashy });
    s.add(rule({ id: "new" }));
    expect(readFileSync(join(dir, "perm-rules.json"), "utf8")).toBe(before);
    expect(open(dir).store.list().map((r) => r.id)).toEqual(["old"]);
    expect(files(dir)).toEqual(["perm-rules.json"]); // file tạm dở dang đã được dọn
  });
  it("lỗi ghi rồi ghi lại được thì lastError về null", () => {
    const dir = tmp();
    let fail = true;
    const s = createRuleStore({ file: join(dir, "perm-rules.json"), now: clock(), fs: faultyFs({ writeFileSync: () => fail }) });
    s.add(rule({ id: "a" }));
    expect(s.lastError()).not.toBeNull();
    fail = false;
    s.add(rule({ id: "b" }));
    expect(s.lastError()).toBeNull();
    expect(open(dir).store.list().map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("rule-store: đọc, hình dạng, hỏng", () => {
  it("JSON hỏng → đổi tên .corrupt-<ms>, bắt đầu rỗng, dùng được tiếp", () => {
    const dir = tmp();
    writeFileSync(join(dir, "perm-rules.json"), '{"v":1,"rules":[{"id":');
    const c = clock(NOW + 5);
    const s = createRuleStore({ file: join(dir, "perm-rules.json"), now: c });
    expect(s.list()).toEqual([]);
    expect(files(dir)).toEqual([`perm-rules.json.corrupt-${NOW + 5}`]);
    expect(readFileSync(join(dir, `perm-rules.json.corrupt-${NOW + 5}`), "utf8")).toContain('"rules"');
    expect(s.add(rule({ id: "a" }))).toBe(true);
    expect(files(dir)).toEqual([`perm-rules.json.corrupt-${NOW + 5}`, "perm-rules.json"].sort());
  });
  it.each([["null", "null"], ["số", "42"], ["chuỗi", '"x"'], ["rỗng", ""], ["đối tượng thiếu rules", '{"v":1}'], ["rules không phải mảng", '{"rules":{}}']])("gốc sai (%s) → coi là hỏng", (_n, text) => {
    const dir = tmp();
    writeFileSync(join(dir, "perm-rules.json"), text);
    const s = open(dir).store;
    expect(s.list()).toEqual([]);
    expect(files(dir).some((f) => f.includes(".corrupt-"))).toBe(true);
  });
  it("phần tử sai bị bỏ, phần tử đúng giữ; id trùng giữ cái đầu; mảng trần và BOM được chấp nhận", () => {
    const dir = tmp();
    const ok1 = rule({ id: "ok1" });
    const bad = [{ id: "x" }, null, 5, "s", { ...ok1, id: "badexp", expiry: "2h" }, { ...ok1, id: "baduses", uses: -3 }, { ...ok1, id: "badscope", scope: { kind: "all", tool: "Bash", dir: "C:\\" } }, { ...ok1, id: "badagent", agent: "evil" }];
    writeFileSync(join(dir, "perm-rules.json"), "\ufeff" + JSON.stringify({ v: 1, rules: [...bad, ok1, { ...ok1, uses: 9 }, rule({ id: "ok2" })] }));
    const s = open(dir).store;
    expect(s.list().map((r) => r.id)).toEqual(["ok1", "ok2"]);
    expect(s.get("ok1")!.uses).toBe(0);
    expect(files(dir)).toEqual(["perm-rules.json"]); // không coi là hỏng
    const dir2 = tmp();
    writeFileSync(join(dir2, "perm-rules.json"), JSON.stringify([ok1]));
    expect(open(dir2).store.list().map((r) => r.id)).toEqual(["ok1"]);
  });
  it("file không tồn tại → rỗng, không tạo file cho tới khi thay đổi", () => {
    const dir = tmp();
    const s = open(dir).store;
    expect(s.list()).toEqual([]);
    expect(files(dir)).toEqual([]);
  });
  it("đọc lỗi (quyền) → rỗng, lastError, không ném", () => {
    const dir = tmp();
    writeFileSync(join(dir, "perm-rules.json"), "[]");
    const s = createRuleStore({ file: join(dir, "perm-rules.json"), now: clock(), fs: faultyFs({ readFileSync: () => true }) });
    expect(s.list()).toEqual([]);
    expect(s.lastError()).not.toBeNull();
  });
  it("tệp có quá MAX_PERM_RULES phần tử: chỉ nạp tối đa MAX_PERM_RULES", () => {
    const dir = tmp();
    writeFileSync(join(dir, "perm-rules.json"), JSON.stringify({ v: 1, rules: Array.from({ length: MAX_PERM_RULES + 50 }, (_, i) => rule({ id: `r${i}` })) }));
    expect(open(dir).store.list()).toHaveLength(MAX_PERM_RULES);
  });
});

describe("rule-store: thao tác", () => {
  it("setExpiry không đổi phạm vi; 1h/1d tính từ `now` truyền vào; forever đặt remindAt; session cần sessionId", () => {
    const { store } = open(tmp());
    store.add(rule({ id: "a", expiry: "1h", expiresAt: NOW + HOUR, remindAt: undefined }));
    const scope = store.get("a")!.scope;
    expect(store.setExpiry("a", "1d", NOW + 10)).toBe(true);
    expect(store.get("a")).toMatchObject({ expiry: "1d", expiresAt: NOW + 10 + DAY, scope });
    expect(store.setExpiry("a", "forever", NOW + 20)).toBe(true);
    expect(store.get("a")).toMatchObject({ expiry: "forever", remindAt: NOW + 20 + FOREVER_REMIND_DAYS * DAY });
    expect(store.get("a")!.expiresAt).toBeUndefined();
    expect(store.setExpiry("a", "session", NOW)).toBe(false);
    expect(store.setExpiry("nope", "1h", NOW)).toBe(false);
    expect(store.setExpiry("a", "9y" as never, NOW)).toBe(false);
    expect(store.get("a")!.expiry).toBe("forever");
    expect(open(tmp()).store.setExpiry("a", "1h", NOW)).toBe(false);
  });
  it("remind: chỉ quy tắc vĩnh viễn; đẩy remindAt sang kỳ sau", () => {
    const dir = tmp();
    const c = clock();
    const { store } = open(dir, c);
    store.add(rule({ id: "f", remindAt: NOW - 1 }));
    store.add(rule({ id: "h", expiry: "1h", expiresAt: NOW + HOUR, remindAt: undefined }));
    expect(store.dueForReview(NOW).map((r) => r.id)).toEqual(["f"]);
    c.advance(5 * DAY);
    expect(store.remind("f")).toBe(true);
    expect(store.get("f")!.remindAt).toBe(NOW + 5 * DAY + FOREVER_REMIND_DAYS * DAY);
    expect(store.dueForReview(NOW + 5 * DAY)).toEqual([]);
    expect(store.remind("h")).toBe(false);
    expect(store.remind("nope")).toBe(false);
    expect(store.dueForReview(NOW + 5 * DAY + FOREVER_REMIND_DAYS * DAY).map((r) => r.id)).toEqual(["f"]);
  });
  it("touch tăng uses và lastUsedAt; ghi gộp ≤ 1 lần/2 s; flush ghi phần treo", () => {
    const dir = tmp();
    const c = clock();
    const { store } = open(dir, c);
    store.add(rule({ id: "a" }));
    c.advance(5000);
    store.touch("a"); // ≥ 2 s kể từ lần ghi cuối → ghi ngay
    expect(open(dir).store.get("a")!.uses).toBe(1);
    c.advance(100);
    store.touch("a"); store.touch("a");
    expect(store.get("a")).toMatchObject({ uses: 3, lastUsedAt: NOW + 5100 });
    expect(open(dir).store.get("a")!.uses).toBe(1); // chưa ghi (gộp)
    store.flush();
    expect(open(dir).store.get("a")!.uses).toBe(3);
    c.advance(3000);
    store.touch("a");
    expect(open(dir).store.get("a")!.uses).toBe(4);
    store.touch("không-có");
  });
  it("endSession xóa đúng quy tắc session của phiên đó", () => {
    const { store } = open(tmp());
    store.add(rule({ id: "s1", expiry: "session", sessionId: "A", remindAt: undefined }));
    store.add(rule({ id: "s2", expiry: "session", sessionId: "B", remindAt: undefined }));
    store.add(rule({ id: "f" }));
    expect(store.endSession("A")).toBe(1);
    expect(store.list().map((r) => r.id)).toEqual(["s2", "f"]);
    expect(store.endSession("A")).toBe(0);
    expect(store.endSession("B")).toBe(1);
    expect(store.list().map((r) => r.id)).toEqual(["f"]);
  });
  it("prune xóa quy tắc 1h/1d đã hết hạn, giữ session và forever", () => {
    const { store } = open(tmp());
    store.add(rule({ id: "h", expiry: "1h", expiresAt: NOW + HOUR, remindAt: undefined }));
    store.add(rule({ id: "d", expiry: "1d", expiresAt: NOW + DAY, remindAt: undefined }));
    store.add(rule({ id: "s", expiry: "session", sessionId: "A", remindAt: undefined }));
    store.add(rule({ id: "f" }));
    expect(store.prune(NOW + HOUR - 1)).toBe(0);
    expect(store.prune(NOW + HOUR)).toBe(1);
    expect(store.list().map((r) => r.id)).toEqual(["d", "s", "f"]);
    expect(store.prune(NOW + 99 * DAY)).toBe(1);
    expect(store.list().map((r) => r.id)).toEqual(["s", "f"]);
  });
  it("trần MAX_PERM_RULES: đầy thì từ chối, nhưng quy tắc đã hết hạn được dọn để nhường chỗ", () => {
    const dir = tmp();
    const c = clock();
    const { store } = open(dir, c);
    for (let i = 0; i < MAX_PERM_RULES; i++) expect(store.add(rule({ id: `r${i}` }))).toBe(true);
    expect(store.add(rule({ id: "extra" }))).toBe(false);
    expect(store.list()).toHaveLength(MAX_PERM_RULES);
    store.revoke("r0");
    expect(store.add(rule({ id: "extra" }))).toBe(true);
    // đầy bằng quy tắc 1h, rồi hết hạn
    const d2 = open(tmp(), c).store;
    for (let i = 0; i < MAX_PERM_RULES; i++) d2.add(rule({ id: `t${i}`, expiry: "1h", expiresAt: NOW + HOUR, remindAt: undefined }));
    expect(d2.add(rule({ id: "n" }))).toBe(false);
    c.advance(2 * HOUR);
    expect(d2.add(rule({ id: "n" }))).toBe(true);
    expect(d2.list().map((r) => r.id)).toEqual(["n"]);
  });
  it("dọn file giả lập: không để rác ngoài perm-rules.json sau chuỗi thao tác", () => {
    const dir = tmp();
    const { store } = open(dir);
    for (let i = 0; i < 20; i++) store.add(rule({ id: `r${i}` }));
    for (let i = 0; i < 10; i++) store.revoke(`r${i}`);
    expect(files(dir)).toEqual(["perm-rules.json"]);
    expect(existsSync(join(dir, "perm-rules.json.tmp"))).toBe(false);
  });
});
