import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LAUNCHER_GROUPS, LAUNCHER_MAX_ROWS } from "../../src/core/m8-types";
import { GROUP_ICON, KNOWN_ICONS, canAlt, detectPrefix, flatten, groupIndexOf, iconFor, jumpGroup, legacyToResponse, lncKey, normalizeResponse, reuseResponse, viewOf, wrapIndex } from "../../src/renderer/launcher/model";
import { resp, row } from "./helpers";

const ctx = { count: 5, groupCount: 2, hasText: true, draft: false };

describe("normalizeResponse", () => {
  it("cắt còn tối đa 8 dòng, bỏ dòng hỏng và nhóm rỗng, không ném lỗi", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, group: "apps", title: `App ${i}` }));
    const r = normalizeResponse({ seq: 3, groups: [{ id: "apps", label: "Ứng dụng", rows: many }, { id: "files", rows: [{ id: "f" }] }, null, { id: "zzz", rows: [{ id: "x", title: "X" }] }] }, 9);
    expect(r.groups.flatMap((g) => g.rows)).toHaveLength(LAUNCHER_MAX_ROWS);
    expect(r.groups.map((g) => g.id)).toEqual(["apps"]);
    expect(r.seq).toBe(3);
    expect(normalizeResponse(null, 7)).toEqual({ seq: 7, mode: "search", groups: [], indexing: false });
    expect(normalizeResponse("rác", 1).groups).toEqual([]);
  });
  it("nhóm lạ rơi về 'commands', số id đổi thành chuỗi, bản nháp luôn needsConfirm", () => {
    const r = normalizeResponse({ groups: [{ id: "lạ", rows: [{ id: 5, title: "T" }] }], mode: "mail", draft: { kind: "mail", fields: { to: "a@b.c", n: 3, bad: {} } } }, 1);
    expect(r.groups[0]!.id).toBe("commands");
    expect(r.groups[0]!.rows[0]!.id).toBe("5");
    expect(r.draft).toEqual({ kind: "mail", fields: { to: "a@b.c", n: "3" }, needsConfirm: true });
    expect(normalizeResponse({ mode: "xyz" }, 1).mode).toBe("search");
    expect(normalizeResponse({ draft: { kind: "lạ", fields: {} } }, 1).draft).toBeUndefined();
  });
});

describe("reuseResponse (memo hóa dòng)", () => {
  const a = resp([["apps", [row("1", "apps", "Chrome"), row("2", "apps", "Code")]], ["files", [row("3", "files", "a.txt")]]], { seq: 1 });
  it("trả lời y hệt: giữ NGUYÊN đối tượng cũ", () => {
    const b = resp([["apps", [row("1", "apps", "Chrome"), row("2", "apps", "Code")]], ["files", [row("3", "files", "a.txt")]]], { seq: 2 });
    expect(reuseResponse(a, b)).toBe(a);
  });
  it("chỉ một dòng đổi: các dòng còn lại giữ đối tượng cũ", () => {
    const b = resp([["apps", [row("1", "apps", "Chrome"), row("2", "apps", "Code Insiders")]], ["files", [row("3", "files", "a.txt")]]], { seq: 2 });
    const m = reuseResponse(a, b);
    expect(m).not.toBe(a);
    expect(m.groups[0]!.rows[0]).toBe(a.groups[0]!.rows[0]);
    expect(m.groups[0]!.rows[1]).not.toBe(a.groups[0]!.rows[1]);
    expect(m.groups[1]).toBe(a.groups[1]);
  });
  it("cùng id nhưng nội dung khác (câu gõ khác) thì không dùng lại", () => {
    const b = resp([["apps", [row("1", "apps", "Notepad")]]]);
    expect(reuseResponse(a, b).groups[0]!.rows[0]!.title).toBe("Notepad");
  });
  it("bản nháp giống nhau dùng lại, khác thì thay", () => {
    const d1 = resp([], { draft: { kind: "mail", fields: { to: "x" }, needsConfirm: true } });
    const d2 = resp([], { draft: { kind: "mail", fields: { to: "x" }, needsConfirm: true } });
    expect(reuseResponse(d1, d2)).toBe(d1);
    const d3 = resp([], { draft: { kind: "mail", fields: { to: "y" }, needsConfirm: true } });
    expect(reuseResponse(d1, d3).draft!.fields.to).toBe("y");
  });
});

describe("dòng phẳng và nhóm", () => {
  const groups = resp([["apps", [row("1", "apps", "a"), row("2", "apps", "b")]], ["files", [row("3", "files", "c")]], ["web", [row("4", "web", "d"), row("5", "web", "e")]]]).groups;
  const f = flatten(groups);
  it("flatten giữ thứ tự và vị trí đầu nhóm", () => {
    expect(f.rows.map((r) => r.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(f.starts).toEqual([0, 2, 3]);
    expect(flatten(undefined).rows).toEqual([]);
  });
  it("mũi tên vòng quanh", () => {
    expect(wrapIndex(4, 1, 5)).toBe(0);
    expect(wrapIndex(0, -1, 5)).toBe(4);
    expect(wrapIndex(2, 1, 5)).toBe(3);
    expect(wrapIndex(0, 1, 0)).toBe(0);
  });
  it("Tab nhảy dòng đầu nhóm kế/trước, vòng quanh; một nhóm thì đứng yên", () => {
    expect(groupIndexOf(f.starts, 1)).toBe(0);
    expect(groupIndexOf(f.starts, 4)).toBe(2);
    expect(jumpGroup(f.starts, 0, 1)).toBe(2);
    expect(jumpGroup(f.starts, 3, 1)).toBe(0);
    expect(jumpGroup(f.starts, 0, -1)).toBe(3);
    expect(jumpGroup([0], 0, 1)).toBe(0);
  });
});

describe("tiền tố chế độ", () => {
  it("> và = là tiền tố ngay; t n m c chỉ khi theo sau bằng khoảng trắng", () => {
    expect(detectPrefix(">sleep")).toEqual({ mode: "command", rest: "sleep", prefix: ">" });
    expect(detectPrefix("= 2+2")).toEqual({ mode: "calc", rest: "2+2", prefix: "=" });
    expect(detectPrefix("t mua sữa")).toEqual({ mode: "task", rest: "mua sữa", prefix: "t" });
    expect(detectPrefix("N họp")?.mode).toBe("note"); // không phân biệt hoa/thường (Caps Lock)
    expect(detectPrefix("n họp")?.mode).toBe("note");
    expect(detectPrefix("m a@b.c hi")?.mode).toBe("mail");
    expect(detectPrefix("c họp 3h")?.mode).toBe("event");
    expect(detectPrefix("chrome")).toBeNull();
    expect(detectPrefix("t")).toBeNull();
    expect(detectPrefix("")).toBeNull();
  });
});

describe("tiền tố chưa có nội dung", () => {
  const s = { settled: true, count: 0, error: false, slow: false, indexing: false, draft: false };
  it("'n ' (phím tắt ghi nhanh mở sẵn) là gợi ý cách gõ, không phải 'không có kết quả cho “n”'", () => {
    for (const mode of ["note", "task", "mail", "event", "calc"] as const) expect(viewOf({ ...s, typed: "n", mode }), mode).toBe("hint");
    expect(viewOf({ ...s, typed: "zzz", mode: "search" })).toBe("none");
    expect(viewOf({ ...s, typed: "> zzz", mode: "command" })).toBe("none");
    expect(viewOf({ ...s, typed: "n", mode: "note", settled: false })).toBe("hint"); // không nháy "đang tìm" khi vừa mở
  });
});

describe("phím", () => {
  it("Esc: có chữ thì xóa chữ, hết chữ mới đóng", () => {
    expect(lncKey({ key: "Escape" }, ctx)).toEqual({ type: "clear" });
    expect(lncKey({ key: "Escape" }, { ...ctx, hasText: false })).toEqual({ type: "hide" });
  });
  it("mũi tên, Ctrl+Home/End", () => {
    expect(lncKey({ key: "ArrowDown" }, ctx)).toEqual({ type: "move", delta: 1 });
    expect(lncKey({ key: "ArrowUp" }, ctx)).toEqual({ type: "move", delta: -1 });
    expect(lncKey({ key: "ArrowDown" }, { ...ctx, count: 0 })).toEqual({ type: "none" });
    expect(lncKey({ key: "End", ctrlKey: true }, ctx)).toEqual({ type: "edge", to: "last" });
    expect(lncKey({ key: "Home" }, ctx)).toEqual({ type: "none" });
  });
  it("Enter = chính, Ctrl+Enter (và Shift+Enter) = phụ, không kết quả thì không làm gì", () => {
    expect(lncKey({ key: "Enter" }, ctx)).toEqual({ type: "run", alt: false });
    expect(lncKey({ key: "Enter", ctrlKey: true }, ctx)).toEqual({ type: "run", alt: true });
    expect(lncKey({ key: "Enter", shiftKey: true }, ctx)).toEqual({ type: "run", alt: true });
    expect(lncKey({ key: "Enter" }, { ...ctx, count: 0 })).toEqual({ type: "none" });
  });
  it("Tab chuyển nhóm khi có từ 2 nhóm; ít hơn hoặc ở bản nháp thì Tab đi như thường", () => {
    expect(lncKey({ key: "Tab" }, ctx)).toEqual({ type: "group", dir: 1 });
    expect(lncKey({ key: "Tab", shiftKey: true }, ctx)).toEqual({ type: "group", dir: -1 });
    expect(lncKey({ key: "Tab" }, { ...ctx, groupCount: 1 })).toEqual({ type: "none" });
    expect(lncKey({ key: "Tab" }, { ...ctx, draft: true })).toEqual({ type: "none" });
  });
  it("bản nháp: Enter và Ctrl+Enter KHÔNG gửi, chỉ chuyển focus tới nút Xác nhận", () => {
    const d = { ...ctx, draft: true };
    expect(lncKey({ key: "Enter" }, d)).toEqual({ type: "focusConfirm" });
    expect(lncKey({ key: "Enter", ctrlKey: true }, d)).toEqual({ type: "focusConfirm" });
    expect(lncKey({ key: "Enter", shiftKey: true }, d)).toEqual({ type: "focusConfirm" });
  });
  it("IME (Telex/VNI/CJK) đang ghép chữ: không xử lý phím nào", () => {
    for (const key of ["Enter", "Escape", "ArrowDown", "Tab"]) {
      expect(lncKey({ key, isComposing: true }, ctx), key).toEqual({ type: "none" });
      expect(lncKey({ key, keyCode: 229 }, ctx), key).toEqual({ type: "none" });
    }
  });
  it("hành động phụ chỉ khi dòng có altHint (kênh cũ: ứng dụng/tệp)", () => {
    expect(canAlt(row("1", "files", "a", { altHint: "Hiện trong thư mục" }), false)).toBe(true);
    expect(canAlt(row("1", "files", "a"), false)).toBe(false);
    expect(canAlt(row("1", "files", "a"), true)).toBe(true);
    expect(canAlt(row("1", "calc", "2"), true)).toBe(false);
    expect(canAlt(undefined, true)).toBe(false);
  });
});

describe("trạng thái vùng kết quả", () => {
  const base = { typed: "", settled: true, count: 0, error: false, slow: false, indexing: false, draft: false };
  it("trống · chờ · đang tải · không có · kết quả · bản nháp · lỗi", () => {
    expect(viewOf(base)).toBe("empty");
    expect(viewOf({ ...base, typed: "x", settled: false })).toBe("pending");
    expect(viewOf({ ...base, typed: "x", settled: false, slow: true })).toBe("loading");
    expect(viewOf({ ...base, typed: "x", indexing: true })).toBe("loading");
    expect(viewOf({ ...base, typed: "x" })).toBe("none");
    expect(viewOf({ ...base, typed: "x", count: 2, settled: false })).toBe("results");
    expect(viewOf({ ...base, typed: "m a@b", draft: true, count: 1 })).toBe("draft");
    expect(viewOf({ ...base, typed: "x", error: true, count: 2 })).toBe("error");
  });
});

describe("kênh cũ → LauncherResponse", () => {
  it("nhóm theo loại, giữ thứ tự, tối đa 8 dòng, đuôi tệp thành icon ext:", () => {
    const items = [
      { id: 1, kind: "app", title: "Chrome", sub: "C:\\x" }, { id: 2, kind: "file", title: "a.pdf", sub: "D:\\a.pdf", ext: ".pdf" },
      { id: 3, kind: "app", title: "Code" }, { id: 4, kind: "calc", title: "4", sub: "2+2" }, { id: 5, kind: "lạ", title: "?" },
      ...Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, kind: "web", title: `w${i}` })),
    ];
    const r = legacyToResponse({ items, indexing: true }, 4);
    expect(r.seq).toBe(4);
    expect(r.indexing).toBe(true);
    expect(r.groups.flatMap((g) => g.rows)).toHaveLength(LAUNCHER_MAX_ROWS);
    expect(r.groups.map((g) => g.id).slice(0, 3)).toEqual(["apps", "files", "calc"]);
    expect(r.groups[0]!.rows.map((x) => x.id)).toEqual(["1", "3"]);
    expect(r.groups[1]!.rows[0]!.icon).toBe("ext:.pdf");
    expect(legacyToResponse(undefined, 1).groups).toEqual([]);
  });
});

describe("icon", () => {
  it("mọi icon dùng làm dự phòng/được liệt kê đều có thật trong icons.tsx", () => {
    const src = readFileSync(join(__dirname, "..", "..", "src", "renderer", "icons.tsx"), "utf8");
    const keys = new Set([...src.matchAll(/^ {2}([a-z]+):/gm)].map((m) => m[1]));
    for (const n of [...KNOWN_ICONS, ...Object.values(GROUP_ICON)]) expect(keys.has(n), n).toBe(true);
    for (const g of LAUNCHER_GROUPS) expect(GROUP_ICON[g], g).toBeTruthy();
  });
  it("ext: vẽ nhãn đuôi tệp; tên lạ rơi về icon của nhóm", () => {
    expect(iconFor({ group: "files", icon: "ext:.pdf" })).toEqual({ kind: "ext", text: "PDF" });
    expect(iconFor({ group: "files", icon: "ext:." })).toEqual({ kind: "icon", name: "note" });
    expect(iconFor({ group: "apps", icon: "khong-co" })).toEqual({ kind: "icon", name: "grid" });
    expect(iconFor({ group: "timer", icon: "timer" })).toEqual({ kind: "icon", name: "timer" });
    expect(iconFor({ group: "web" })).toEqual({ kind: "icon", name: "link" });
  });
});
