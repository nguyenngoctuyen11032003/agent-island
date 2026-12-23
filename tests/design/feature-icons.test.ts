import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { FEATURE_ICON, type FeatureId } from "../../src/core/feature-icons";
import { viewSize } from "../../src/core/island-view";
import { ISLAND_COMMANDS } from "../../src/core/lnc-commands";
import { RosterIcon } from "../../src/renderer/agents/roster/icons";
import { RosterBadgeView } from "../../src/renderer/agents/roster/RosterBadge";
import { CORE_DOCK } from "../../src/renderer/dock-tabs";
import { Icon, StateIcon } from "../../src/renderer/icons";
import { EMPTY_BOARD } from "../../src/core/agent-board";
import { bubbleBody, extraRingsText } from "../../src/renderer/Pill";
import { GROUP_ICON, KNOWN_ICONS } from "../../src/renderer/launcher/model";
import { MOD_HUES, TOOL_HUES } from "../../src/renderer/settings-hues";
import { ISLAND_TABS } from "../../src/renderer/tabs-registry";

const F = FEATURE_ICON as Record<string, string>;
const html = (e: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(e);
const paths = (s: string) => [...s.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

describe("một chức năng, một icon", () => {
  it("mọi icon chức năng đều có hình thật (không rơi về icon agent)", () => {
    const agent = html(h(Icon, { name: "agent" }));
    for (const [id, name] of Object.entries(FEATURE_ICON)) if (name !== "agent") expect(html(h(Icon, { name })), id).not.toBe(agent);
  });
  it("dock, trang Tính năng, Launcher dùng đúng icon trong bảng", () => {
    for (const x of [...CORE_DOCK, ...ISLAND_TABS]) if (x.id in F) expect(x.icon, x.id).toBe(F[x.id]);
    for (const [id, x] of Object.entries({ ...MOD_HUES, ...TOOL_HUES })) expect(x.icon, id).toBe(F[id]);
    for (const id of ["inbox", "calendar", "notes", "clipboard", "tasks", "timer"] as const) expect(GROUP_ICON[id], id).toBe(F[id]);
    for (const c of ISLAND_COMMANDS) if (c.id.startsWith("tab:") && c.id.slice(4) in F) expect(c.icon, c.id).toBe(F[c.id.slice(4) as FeatureId]);
    for (const c of ISLAND_COMMANDS) expect(KNOWN_ICONS.has(c.icon) || c.icon === "x", c.id).toBe(true);
  });
  it("trạng thái agent: bảng agent và huy hiệu dùng cùng hình", () => {
    expect(paths(html(h(StateIcon, { state: "running" })))).toEqual(paths(html(h(RosterIcon, { name: "running" }))));
    expect(paths(html(h(StateIcon, { state: "done" })))).toEqual(paths(html(h(RosterIcon, { name: "done" }))));
    expect(paths(html(h(StateIcon, { state: "waiting" })))).toEqual(paths(html(h(RosterIcon, { name: "input" }))));
  });
  it("mọi tên icon viết trong giao diện đều tồn tại", () => {
    const src = join(__dirname, "../../src/renderer");
    const agent = html(h(Icon, { name: "agent" }));
    const bad: string[] = [];
    for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!f.endsWith(".tsx")) continue;
      for (const m of readFileSync(join(src, f), "utf8").matchAll(/<Icon name="(\w+)"/g)) if (m[1] !== "agent" && html(h(Icon, { name: m[1]! })) === agent) bad.push(`${f}: ${m[1]}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("dạng nhỏ: agent chỉ là vòng tròn có số", () => {
  const run: Activity = { moduleId: "agents", key: "running", priority: 1, persistent: true, createdAt: 1, summary: { icon: "agent", text: "UI cửa sổ chatbot mở rộng", tone: "run" }, data: { count: 1 } } as Activity;
  const song: Activity = { moduleId: "media", key: "now", priority: 1, persistent: true, createdAt: 1, summary: { icon: "music", text: "Bài hát", tone: "info" } } as Activity;
  const media = { status: "Playing", title: "Bài hát", artist: "A" } as never;
  it("bong bóng chính không còn tên phiên, chỉ có số", () => {
    for (const role of ["primary", "secondary"] as const) {
      const s = html(h("div", null, bubbleBody(run, role, undefined)));
      expect(s).not.toContain("chatbot");
      expect(s).toMatch(/ros-ring[^>]*>.*<b class="ros-n">1<\/b>/);
    }
  });
  it("bong bóng trái kèm vòng đã xong / chưa giao việc; bong bóng phải thì không", () => {
    const board = { ...EMPTY_BOARD, counts: { ...EMPTY_BOARD.counts, running: 2, done: 4, unseen: 1, idle: 3 } };
    for (const a of [run, song]) {
      const left = html(h("div", null, bubbleBody(a, "primary", media, undefined, board)));
      expect(left).toMatch(/is-done.*>1<\/b>.*is-idle.*>3<\/b>/);
      expect(html(h("div", null, bubbleBody(a, "secondary", media, undefined, board)))).not.toMatch(/is-done|is-idle/);
    }
    expect(extraRingsText("vi", undefined, board)).toBe("1 đã xong, 3 chưa giao việc");
    expect(extraRingsText("vi", undefined, EMPTY_BOARD)).toBe("");
  });
  it("viên thuốc và bong bóng dùng cùng một vòng đếm", () => {
    const s = html(h(RosterBadgeView, { model: { chips: [{ id: "running", kind: "running", icon: "running", count: 3, label: "3 đang chạy" }], attention: false, active: 3, working: 3, aria: "3" } }));
    expect(s).toContain("ros-ring"); expect(s).not.toContain("ros-ic-running");
  });
  it("nhạc ở bong bóng phụ có nhịp; khung thu lại vừa đúng hai hình", () => {
    expect(html(h("div", null, bubbleBody(song, "secondary", media)))).toContain("wave");
    expect(viewSize("bubbles", { widthAvailable: 560, naturalW: 40 }).w).toBe(40 + 8 + 40);
    expect(viewSize("bubbles", { widthAvailable: 560, naturalW: 40, secondaryW: 66 }).w).toBe(40 + 8 + 68);
  });
});
