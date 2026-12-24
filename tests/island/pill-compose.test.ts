// Island thu gọn: việc gì làm viên chính, việc gì tách ra bong bóng phụ, nhạc đang phát luôn hiện (kể cả khi trọng tài đã lọc).
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Activity, Priority } from "../../src/core/activity";
import { arbitrate } from "../../src/core/arbiter";
import { chooseView } from "../../src/core/island-view";
import { composePill, pillPair, swapPill, type ComposeInput, type PillComposition } from "../../src/core/pill-compose";
import { POLICY_TABLE } from "../../src/core/profile-policy";
import { Pill } from "../../src/renderer/Pill";
import { PillBubbles } from "../../src/renderer/PillBubbles";

// useLiveMotion đọc document ngay lúc vẽ.
vi.stubGlobal("document", { hidden: false, visibilityState: "visible", documentElement: { dataset: {}, getAttribute: () => null }, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} });

let t = 0;
const act = (moduleId: string, key: string, priority: Priority, icon = "agent", over: Partial<Activity> = {}): Activity => ({ moduleId, key, priority, persistent: true, createdAt: ++t, summary: { icon, text: `${moduleId}:${key}`, tone: "info" }, ...over });
const music = () => act("media", "now", 1, "music");
const focus = () => act("pomodoro", "run", 3, "timer", { data: { mode: "focus" }, summary: { icon: "timer", text: "Tập trung", tone: "info", countdownTo: 1_500_000 } });
const call = () => act("calls", "incall", 3, "mic");
const meeting = () => act("calendar", "next", 2, "calendar");
const needs = () => act("agents", "needs-you", 3, "needs");
const running = () => act("agents", "running", 1);
const update = () => act("updater", "update", 1, "download");
const reminder = () => act("schedule", "due:1:2", 3, "bell");
const song = { status: "Playing", title: "Nơi này có anh", artist: "Sơn Tùng M-TP" };
const marks = (needs = 0, running = 0, done = 0) => ({ needs, running, done });

const compose = (acts: Activity[], over: Partial<ComposeInput> = {}) => {
  const [primary, secondary, ...queue] = acts;
  return composePill({ arb: { primary, secondary, overflow: queue.length, queue }, media: acts.some((a) => a.moduleId === "media") ? song : undefined, ...over });
};
/** "chính [kèm] | phụ": đúng ký hiệu của bảng luật. */
const shape = (c: PillComposition) => {
  if (!c.headline) return "yên";
  const id = (a: Activity) => ({ media: "M", pomodoro: "T", calls: "C", calendar: "O", updater: "U", schedule: "D" } as Record<string, string>)[a.moduleId] ?? (a.key === "needs-you" ? "N" : "R");
  const mark = { needs: "N", running: "R", done: "D" } as const;
  const acc = [...c.accessories.agents.map((m) => mark[m]), c.accessories.mail && "mail", c.accessories.more ? `+${c.accessories.more}` : ""].filter(Boolean).join(",");
  const sat = c.satellite ? (c.satellite.marks ? c.satellite.marks.map((m) => mark[m]).join("+") : id(c.satellite.activity!)) : "";
  return `${id(c.headline)}${acc ? ` [${acc}]` : ""}${sat ? ` | ${sat}` : ""}`;
};

describe("bảng tổ hợp (nhạc M, đồng hồ T, cuộc gọi C, việc khác O, cần bạn N, đang chạy R, đã xong D)", () => {
  const rows: [string, () => Activity[], Partial<ComposeInput>, string][] = [
    ["M một mình", () => [music()], {}, "M"],
    ["M+N", () => [music()], { marks: marks(1) }, "M | N"],
    ["M+D", () => [music()], { marks: marks(0, 0, 1) }, "M | D"],
    ["M+R", () => [music(), running()], { marks: marks(0, 1) }, "M | R"],
    ["M+N+D (ảnh 6)", () => [music()], { marks: marks(1, 0, 1), unread: 9 }, "M [mail] | N+D"],
    ["T một mình", () => [focus()], {}, "T"],
    ["T+M", () => [focus(), music()], {}, "T | M"],
    ["T+M+N", () => [focus(), music()], { marks: marks(1) }, "T [N] | M"],
    ["T+M+D (ảnh 7)", () => [focus()], { media: song, marks: marks(0, 0, 1), unread: 8 }, "T [D,mail] | M"],
    ["T+M+R+D: 'đã xong' không bị 'đang chạy' đẩy mất", () => [focus(), music()], { marks: marks(0, 1, 1) }, "T [R,D] | M"],
    ["M+N+R+D: dấu thứ ba kèm viên chính", () => [music()], { marks: marks(1, 1, 1) }, "M [D] | N+R"],
    ["cập nhật (mức 1) không giành chỗ cần bạn", () => [needs(), update()], { marks: marks(1) }, "N | U"],
    ["cập nhật (mức 1) không giành chỗ bài hát", () => [update(), music(), running()], { marks: marks(0, 1) }, "M [+1] | R"],
    ["việc khác mức 2 không đè cần bạn mức 3", () => [needs(), meeting()], { marks: marks(1) }, "N | O"],
    ["lời nhắc đến giờ đứng trước đồng hồ", () => [reminder(), focus(), music()], {}, "D [+1] | M"],
    ["lời nhắc đến giờ, không nhạc", () => [reminder(), focus()], {}, "D | T"],
    ["T+N, không nhạc", () => [focus()], { marks: marks(1) }, "T | N"],
    ["T+R+D, không nhạc", () => [focus(), running()], { marks: marks(0, 1, 1) }, "T | R+D"],
    ["C+M+T", () => [call(), focus(), music()], {}, "C [+1] | M"],
    ["C+T", () => [call(), focus()], {}, "C | T"],
    ["C+agent", () => [call()], { marks: marks(1, 2) }, "C | N+R"],
    ["O+M", () => [meeting(), music()], {}, "O | M"],
    ["T+O", () => [focus(), meeting()], {}, "T | O"],
    ["N+M, cần bạn là hoạt động", () => [needs(), music()], { marks: marks(1) }, "N | M"],
    ["N+D", () => [needs()], { marks: marks(1, 0, 1) }, "N | D"],
    ["R+D", () => [running()], { marks: marks(0, 1, 1) }, "R | D"],
    ["chỉ có thư và dấu yên", () => [], { marks: marks(0, 0, 2), unread: 3 }, "yên"],
  ];
  it.each(rows)("%s", (_n, acts, over, want) => {
    expect(shape(compose(acts(), over))).toBe(want);
  });

  it("tách đôi đúng khi có bong bóng phụ; tắt cài đặt / chật / chip-only thì gộp một viên", () => {
    const view = (c: PillComposition, over: object = {}) => {
      const p = pillPair(c);
      return p ? chooseView({ arb: { ...p, mode: "compact" }, widthAvailable: 600, bubbles: true, ...over }).view : "pill";
    };
    for (const [n, acts, over, want] of rows) expect(view(compose(acts(), over)), n).toBe(want.includes("|") ? "bubbles" : "pill");
    const c = compose([focus(), music(), running()], { marks: marks(0, 1) });
    expect(view(c)).toBe("bubbles"); // ba việc cùng lúc vẫn tách
    expect(view(c, { bubbles: false })).toBe("pill");
    expect(view(c, { widthAvailable: 120 })).toBe("pill");
  });

  it("trăng chỉ khi DND và viên chính không phải cuộc gọi / tập trung; huy hiệu hồ sơ ẩn khi chính là cuộc gọi hay đồng hồ", () => {
    expect(compose([focus()], { dnd: true })).toMatchObject({ showMoon: false, showProfile: false });
    expect(compose([call()], { dnd: true })).toMatchObject({ showMoon: false, showProfile: false });
    expect(compose([music()], { dnd: true })).toMatchObject({ showMoon: true, showProfile: true });
    expect(compose([], { dnd: true })).toMatchObject({ showMoon: true, showProfile: true });
  });

  it("việc khẩn mức 4 luôn là chính và không bị đổi xuống phụ; bấm phụ thì đổi chỗ việc thường", () => {
    const urgent = act("system", "hot", 4, "alert");
    const c = compose([urgent, music()]);
    expect(c.headline).toBe(urgent);
    expect(swapPill(c)).toBe(c);
    const s = swapPill(compose([focus(), music()]));
    expect([s.headline!.moduleId, s.satellite!.activity!.moduleId]).toEqual(["media", "pomodoro"]);
    const m = compose([music()], { marks: marks(1) });
    expect(swapPill(m)).toBe(m); // dấu agent không phải hoạt động
  });
});

describe("nhạc đang phát luôn hiện dù trọng tài đã lọc", () => {
  const now = 1_000_000;
  const acts = () => [{ ...focus(), createdAt: now - 1000 }, { ...music(), createdAt: now - 2000 }];
  const profile = { primary: "focus" as const, overlays: [], policy: POLICY_TABLE.focus, overridden: false };

  it("Tập trung + Không làm phiền + hồ sơ chỉ hiện đồng hồ (ảnh 7): nhạc thành bong bóng phụ", () => {
    for (const input of [{ activities: acts(), now, dnd: true }, { activities: acts(), now, dnd: false, profile }, { activities: acts(), now, dnd: true, profile }]) {
      const arb = arbitrate({ ...input, dndOwners: ["pomodoro"] }); // đồng hồ là chủ DND nên vẫn hiện
      expect([arb.primary?.moduleId, arb.secondary]).toEqual(["pomodoro", undefined]); // trọng tài giữ nguyên hành vi
      const c = composePill({ arb, media: song, dnd: input.dnd });
      expect(c.satellite).toMatchObject({ kind: "music" });
      expect(c.satellite!.activity!.summary.text).toBe("Nơi này có anh");
    }
  });
  it("hồ sơ ẩn island hoặc module tắt: không nhạc; tạm dừng: không nhạc, trừ khi chuột còn đang giữ nút", () => {
    expect(composePill({ arb: { primary: focus(), overflow: 0 }, media: song, mediaAllowed: false }).music).toBe(false);
    const paused = { ...song, status: "Paused" };
    expect(composePill({ arb: { primary: focus(), overflow: 0 }, media: paused }).music).toBe(false);
    expect(composePill({ arb: { primary: focus(), overflow: 0 }, media: paused, holdMedia: true }).satellite!.kind).toBe("music");
  });
  it("hồ sơ che nội dung riêng: còn biết là có nhạc nhưng không lộ tên bài", () => {
    const c = composePill({ arb: { overflow: 0 }, media: song, hidePrivate: true });
    expect(c).toMatchObject({ music: true, quietTitle: true });
    expect(JSON.stringify(c.headline)).not.toContain("Nơi này");
  });
});

describe("vẽ: viên thuốc gộp và hai bong bóng", () => {
  const badge = h("span", { className: "inb-badge inb-pill" }, "8");
  const c = () => composePill({ arb: { primary: focus(), overflow: 0 }, media: song, marks: marks(0, 0, 1), unread: 8, dnd: true });
  const board = { items: [{}], counts: { needs: 0, running: 0, done: 1, idle: 0, unseen: 1 }, needsByReason: { permission: 0, question: 0, plan: 0, input: 0, error: 0, reply: 0 }, background: 0, helpers: 0 } as never;

  it("viên gộp (ảnh 7): đồng hồ, ảnh bìa + đúng một ô nhạc, dấu đã xong, thư; không trăng, không vòng đếm ngược thừa", () => {
    const out = renderToStaticMarkup(h(Pill, { arb: { primary: focus(), overflow: 0 } as never, sessions: [], dnd: true, now: 0, onOpen: () => {}, media: song as never, board, trailing: badge, unread: 8 }));
    expect(out.match(/class="pm-slot/g)).toHaveLength(1);
    expect(out).toContain("cover");
    expect(out).toContain('data-kind="done"');
    expect(out).toContain("inb-pill");
    expect(out).not.toContain("lz-left");
    expect(out.match(/<svg/g)!.length).toBeGreaterThan(0);
  });

  it("hai bong bóng: có nút nhạc ở phía nhạc, chip thư và dấu agent ở bong bóng chính", () => {
    const out = renderToStaticMarkup(h(PillBubbles, { comp: c(), media: song as never, board, now: 0, mail: badge, onOpen: () => {}, onSwap: () => {}, onOpenInbox: () => {}, onOpenAgents: () => {} }));
    const [main, sat] = out.split('data-role="secondary"');
    expect(main).toContain("inb-pill");
    expect(main).toContain('data-kind="done"');
    expect(main).not.toContain("pm-slot");
    expect(sat).toContain("pm-slot");
    expect(sat).toContain("cover");
  });

  it("nhạc làm chính, cần bạn + đã xong tách sang phải (ảnh 6): bong bóng phụ mở trang Agent chứ không đổi chỗ", () => {
    const b = { ...(board as object), counts: { needs: 1, running: 0, done: 1, idle: 0, unseen: 1 }, needsByReason: { permission: 0, question: 0, plan: 0, input: 0, error: 0, reply: 1 } } as never;
    const comp = composePill({ arb: { primary: music(), overflow: 0 }, media: song, marks: marks(1, 0, 1), unread: 9 });
    const out = renderToStaticMarkup(h(PillBubbles, { comp, media: song as never, board: b, now: 0, mail: badge, onOpen: () => {}, onSwap: () => {}, onOpenInbox: () => {}, onOpenAgents: () => {} }));
    const [main, sat] = out.split('data-role="secondary"');
    expect(main).toContain("pm-slot");
    expect(main).toContain("inb-pill");
    expect(sat).toMatch(/data-kind="needs".*data-kind="done"/);
    expect(sat).toMatch(/aria-label="Mở /);
    expect(sat).not.toContain("làm hoạt động chính");
  });

  it("đã xong + đang chạy + chưa giao việc cạnh đồng hồ và nhạc: viên gộp lẫn bong bóng đều không mất dấu nào", () => {
    const b = { ...(board as object), items: [{}, {}, {}], counts: { needs: 0, running: 1, done: 1, idle: 1, unseen: 1 } } as never;
    const merged = renderToStaticMarkup(h(Pill, { arb: { primary: focus(), overflow: 0 } as never, sessions: [], dnd: false, now: 0, onOpen: () => {}, media: song as never, board: b }));
    expect(merged).toContain('data-kind="running"');
    expect(merged).toContain('data-kind="done"');
    const comp = composePill({ arb: { primary: focus(), overflow: 0 }, media: song, marks: marks(0, 1, 1) });
    const out = renderToStaticMarkup(h(PillBubbles, { comp, media: song as never, board: b, now: 0, rec: h("span", { className: "nte-bubble-rec" }), onOpen: () => {}, onSwap: () => {}, onOpenInbox: () => {}, onOpenAgents: () => {} }));
    const [main, sat] = out.split('data-role="secondary"');
    for (const kind of ['data-kind="running"', 'data-kind="done"', "is-idle"]) expect(main).toContain(kind);
    expect(main).toContain("nte-bubble-rec"); // chấm ghi âm ở bong bóng chính, không đè lên bong bóng phụ
    expect(sat).not.toContain("nte-bubble-rec");
    expect(main).toMatch(/aria-label="[^"]*chưa giao việc[^"]*ghi âm/i);
  });
});
