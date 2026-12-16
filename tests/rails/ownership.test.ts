import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { checkChanges, findAgent, globToRegExp, parseOwnership } from "../../scripts/ownership-lib.mjs";

type Agent = { letter: string; slug: string; branch: string; ipc: string[]; patterns: Array<{ glob: string; newOnly: boolean }> };
const MD = readFileSync("OWNERSHIP.md", "utf8");
const agents: Agent[] = parseOwnership(MD);

describe("globToRegExp", () => {
  const m = (g: string, p: string) => globToRegExp(g).test(p);
  it("** khớp nhiều cấp, * chỉ một cấp, {a,b} là lựa chọn", () => {
    expect(m("src/main/providers/**", "src/main/providers/a/b.ts")).toBe(true);
    expect(m("src/main/providers/**", "src/main/providers.ts")).toBe(false);
    expect(m("NOTES/x-*.md", "NOTES/x-spec.md")).toBe(true);
    expect(m("NOTES/x-*.md", "NOTES/x-a/b.md")).toBe(false);
    expect(m("src/renderer/i18n/{peeks,media}.ts", "src/renderer/i18n/media.ts")).toBe(true);
    expect(m("src/renderer/i18n/{peeks,media}.ts", "src/renderer/i18n/calendar.ts")).toBe(false);
    expect(m("src/a.ts", "src/a.tsx")).toBe(false);
    expect(m("src/a.ts", "src/aXts")).toBe(false);
  });
});

describe("OWNERSHIP.md", () => {
  it("có đủ 8 agent A..H, slug và nhánh feat/<slug>", () => {
    expect(agents.map((a) => a.letter)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H"]);
    for (const a of agents) { expect(a.branch).toBe(`feat/${a.slug}`); expect(a.patterns.length).toBeGreaterThan(0); }
  });

  it("findAgent nhận chữ cái, slug hoặc tên nhánh", () => {
    expect(findAgent(agents, "d")?.slug).toBe("calendar");
    expect(findAgent(agents, "calendar")?.letter).toBe("D");
    expect(findAgent(agents, "feat/calendar")?.letter).toBe("D");
    expect(findAgent(agents, "Z")).toBeUndefined();
    // Nhánh phụ của agent (CI dùng tên nhánh PR): feat/<slug>-… hoặc feat/<slug>/…
    expect(findAgent(agents, "feat/calendar-v2")?.letter).toBe("D");
    expect(findAgent(agents, "feat/peeks-media/fix")?.letter).toBe("F");
    expect(findAgent(agents, "feat/calendarx")).toBeUndefined();
  });

  it("không có file nào thuộc hai agent: mọi đường dẫn cụ thể của agent này không khớp mẫu của agent khác", () => {
    for (const a of agents) {
      const concrete = a.patterns.map((p) => p.glob).filter((g) => !/[*{?]/.test(g));
      for (const b of agents) {
        if (a === b) continue;
        for (const f of concrete) expect(b.patterns.some((p) => globToRegExp(p.glob).test(f)), `${f} (${a.letter}) cũng khớp ${b.letter}`).toBe(false);
      }
    }
  });

  it("namespace IPC không trùng giữa các agent", () => {
    const all = agents.flatMap((a) => a.ipc);
    expect(new Set(all).size).toBe(all.length);
  });

  it("không agent nào được sửa file chung", () => {
    const shared = ["src/main/index.ts", "src/main/preload.ts", "src/main/settings.ts", "src/main/modules/host.ts", "src/core/types.ts", "src/renderer/App.tsx", "src/renderer/Settings.tsx", "src/renderer/island.css", "src/renderer/i18n.ts", "package.json", "electron-builder.yml", "README.md", "OWNERSHIP.md", "src/main/features/index.ts", "src/main/settings-fragments/index.ts", "src/renderer/tabs-registry.ts", "src/renderer/settings-tabs/index.ts", "src/main/modules/index.ts", "src/renderer/settings.css", "scripts/check-ownership.mjs"];
    for (const a of agents) {
      const r = checkChanges(a, shared.map((path) => ({ status: "M", path })));
      expect(r.violations.length, a.letter).toBe(shared.length);
    }
  });
});

describe("checkChanges", () => {
  const D = () => findAgent(agents, "D") as Agent;
  const G = () => findAgent(agents, "G") as Agent;
  it("file trong phạm vi đạt, ngoài phạm vi bị báo, đường dẫn \\ được chuẩn hóa", () => {
    const r = checkChanges(D(), [
      { status: "A", path: "src/core/ical.ts" },
      { status: "M", path: "src\\renderer\\tabs\\calendar.ts" },
      { status: "A", path: "NOTES/calendar.md" },
      { status: "A", path: "NOTES/calendar-spec.md" },
      { status: "A", path: "docs/adr/calendar-0001-parser.md" },
      { status: "M", path: "src/core/reducer.ts" },
    ]);
    expect(r.violations.map((v: { path: string }) => v.path)).toEqual(["src/core/reducer.ts"]);
  });

  it("mẫu (new): được THÊM file mới nhưng không được sửa/xóa file có sẵn", () => {
    const r = checkChanges(G(), [
      { status: "A", path: "scripts/release-notes.mjs" },
      { status: "M", path: "scripts/check-ownership.mjs" },
      { status: "D", path: "scripts/ownership-lib.mjs" },
    ]);
    expect(r.violations.map((v: { path: string }) => v.path)).toEqual(["scripts/check-ownership.mjs", "scripts/ownership-lib.mjs"]);
  });
});
