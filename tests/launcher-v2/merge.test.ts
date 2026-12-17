import { describe, expect, it } from "vitest";
import { GROUP_ORDER, pickRows, toGroups, totalRows, type Scored } from "../../src/core/lnc-merge";
import { LAUNCHER_GROUPS, LAUNCHER_MAX_ROWS, type LauncherGroupId } from "../../src/core/m8-types";
import { ISLAND_COMMANDS, matchCommands } from "../../src/core/lnc-commands";
import { boundedDistance, fuzzyScore } from "../../src/core/lnc-fuzzy";

const mk = (group: LauncherGroupId, n: number, base = 50): Array<Scored & { id: string }> => Array.from({ length: n }, (_, i) => ({ group, score: base - i, id: `${group}${i}` }));
const ALL_ON = Object.fromEntries(LAUNCHER_GROUPS.map((g) => [g, true])) as Record<LauncherGroupId, boolean>;

describe("pickRows", () => {
  it("TỔNG ≤ 8 dù mọi nhóm đều đầy", () => {
    const all = LAUNCHER_GROUPS.flatMap((g) => mk(g, 20));
    const p = pickRows(all, ALL_ON);
    expect(p.length).toBeLessThanOrEqual(LAUNCHER_MAX_ROWS);
    expect(p.length).toBe(LAUNCHER_MAX_ROWS);
  });
  it("luôn giữ chỗ cho dòng web/agent", () => {
    const p = pickRows([...mk("apps", 10), ...mk("files", 10), ...mk("notes", 10), ...mk("web", 1, 5)], ALL_ON);
    expect(p.some((x) => x.group === "web")).toBe(true);
    expect(p.length).toBe(8);
  });
  it("thứ tự nhóm cố định; trong nhóm điểm giảm dần", () => {
    const p = pickRows([...mk("web", 1), ...mk("files", 2, 30), ...mk("apps", 3, 40), ...mk("calc", 1, 1), ...mk("apps", 1, 99)], ALL_ON);
    const seen = [...new Set(p.map((x) => x.group))];
    expect(seen).toEqual(GROUP_ORDER.filter((g) => seen.includes(g)));
    const apps = p.filter((x) => x.group === "apps").map((x) => x.score);
    expect(apps).toEqual([...apps].sort((a, b) => b - a));
    expect(seen[0]).toBe("calc");
    expect(seen[seen.length - 1]).toBe("web");
  });
  it("tôn trọng settings.sources: nhóm tắt bị bỏ hẳn", () => {
    const src = { ...ALL_ON, files: false, inbox: false };
    const p = pickRows([...mk("apps", 2), ...mk("files", 5), ...mk("inbox", 3)], src);
    expect(p.map((x) => x.group)).toEqual(["apps", "apps"]);
  });
  it("mỗi nhóm có trần; nhóm khác nhau cùng có chỗ", () => {
    const p = pickRows([...mk("apps", 10), ...mk("files", 10), ...mk("notes", 10), ...mk("tasks", 10)], ALL_ON);
    const count = (g: LauncherGroupId) => p.filter((x) => x.group === g).length;
    expect(count("apps")).toBeLessThanOrEqual(4);
    expect(count("files")).toBeGreaterThan(0);
    expect(count("notes")).toBeGreaterThan(0);
    expect(count("tasks")).toBeGreaterThan(0);
  });
  it("rỗng, không ném lỗi", () => expect(pickRows([], ALL_ON)).toEqual([]));
  it("max tùy chọn không vượt", () => expect(pickRows(mk("apps", 10), ALL_ON, 2)).toHaveLength(2));
  it("toGroups gom theo nhóm, nhãn vi/en, tổng khớp", () => {
    const p = pickRows([...mk("apps", 2), ...mk("files", 2)], ALL_ON);
    const g = toGroups(p, true, (c) => ({ id: c.id as string, group: c.group, title: c.id as string }));
    expect(g.map((x) => x.id)).toEqual(["apps", "files"]);
    expect(g[0]!.label).toBe("Ứng dụng");
    expect(toGroups(p, false, (c) => ({ id: "x", group: c.group, title: "" }))[0]!.label).toBe("Applications");
    expect(totalRows(g)).toBe(4);
  });
});

describe("lệnh island (dữ liệu + khớp mờ)", () => {
  it("id ổn định và duy nhất", () => {
    const ids = ISLAND_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const need of ["tab:home", "dnd:on", "dnd:off", "focus:start", "focus:cancel", "settings:open", "app:quit"]) expect(ids).toContain(need);
  });
  it("khớp tên vi/en, không dấu, từ khóa", () => {
    expect(matchCommands("cai dat")[0]!.def.id).toBe("settings:open");
    expect(matchCommands("settings")[0]!.def.id).toBe("settings:open");
    expect(matchCommands("thoat")[0]!.def.id).toBe("app:quit");
    expect(matchCommands("mo cai dat")[0]!.def.id).toBe("settings:open");
    expect(matchCommands("dnd").map((m) => m.def.id)).toEqual(expect.arrayContaining(["dnd:on", "dnd:off"]));
    expect(matchCommands("ghi chu").some((m) => m.def.id === "tab:notes")).toBe(true);
  });
  it("tham số phút", () => {
    const m = matchCommands("focus 45").find((x) => x.def.id === "focus:start")!;
    expect(m.arg).toBe(45);
    expect(matchCommands("tap trung 999").find((x) => x.def.id === "focus:start")!.arg).toBe(240);
    expect(matchCommands("focus").find((x) => x.def.id === "focus:start")!.arg).toBeUndefined();
  });
  it("rỗng → tất cả; vô nghĩa → không có", () => {
    expect(matchCommands("").length).toBe(ISLAND_COMMANDS.length);
    expect(matchCommands("zqxjkv")).toEqual([]);
  });
});

describe("tìm mờ", () => {
  it("giữ hành vi score cũ, thêm chữ cái đầu và gõ sai", () => {
    expect(fuzzyScore("Google Chrome", "chrome")).toBeGreaterThan(50);
    expect(fuzzyScore("Visual Studio Code", "vsc")).toBe(55);
    expect(fuzzyScore("Google Chrome", "chorme")).toBe(30);
    expect(fuzzyScore("Google Chrome", "xyzq")).toBe(0);
    expect(fuzzyScore("Nhạc yêu thích", "nhac")).toBeGreaterThan(50);
  });
  it("khoảng cách bị chặn", () => {
    expect(boundedDistance("chrome", "chorme", 1)).toBe(1);
    expect(boundedDistance("abc", "xyz", 1)).toBe(2);
    expect(boundedDistance("a", "abcdef", 1)).toBe(2);
  });
});
