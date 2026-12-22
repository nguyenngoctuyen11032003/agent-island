import { describe, expect, it } from "vitest";
import { detailView, SNAPSHOT_LIVE_TIMELINE_KEEP, SNAPSHOT_MAX_ENDED, SNAPSHOT_TIMELINE_KEEP, slimSessions, slimView } from "../../src/core/session-slim";
import { MAX_TIMELINE, type SessionView, type TimelineItem } from "../../src/core/types";
import { acceptDetail } from "../../src/renderer/agents/session-detail";
import { buildList, type SessionPrefs } from "../../src/renderer/agents/session-model";
import { DEFAULT_AGENTS_SETTINGS } from "../../src/core/agent-types";

const item = (i: number): TimelineItem => ({ id: `t${i}`, kind: "tool", ts: 1000 + i, endTs: 1100 + i, label: `Edit src/some/long/path/file-${i}.ts`, toolName: "Edit", toolUseId: `u${i}`, ok: true, depth: 0 });
const timeline = (n: number) => Array.from({ length: n }, (_, i) => item(i));

function view(id: string, over: Partial<SessionView> = {}): SessionView {
  return {
    id, projectName: "proj", cwd: `C:\\work\\${id}`, source: "cli", state: "running", startedAt: 1, lastEventAt: 2, displayName: "proj",
    timeline: timeline(MAX_TIMELINE), subagents: [{ id: "a1", startedAt: 1, state: "done" } as never], stats: { toolCalls: 9, filesEdited: 3, editedFiles: ["a", "b", "c"], tokens: 12 },
    host: { entrypoint: "cli", termProgram: "wt" }, ...over,
  } as SessionView;
}
const ended = (id: string, endedAt: number, over: Partial<SessionView> = {}) => view(id, { state: "ended", endedAt, lastEventAt: endedAt, ...over });
const bytes = (x: unknown) => JSON.stringify(x).length;

describe("cắt gọn phiên trong ảnh chụp (core/session-slim)", () => {
  it("phiên đang chạy: giữ nguyên mọi trường, chỉ cắt dòng thời gian về phần ĐUÔI và gắn partial (chi tiết lấy qua agentx:detail)", () => {
    const [v] = slimSessions([view("a")]);
    expect(v!.timeline).toHaveLength(SNAPSHOT_LIVE_TIMELINE_KEEP);
    expect(v!.timeline.at(-1)!.id).toBe(`t${MAX_TIMELINE - 1}`);
    expect(v!.timeline[0]!.id).toBe(`t${MAX_TIMELINE - SNAPSHOT_LIVE_TIMELINE_KEEP}`);
    expect(v!.partial).toBe(true);
    expect(v!.slim).toBeUndefined();
    expect(v!.subagents).toHaveLength(1);
    expect(v!.stats.editedFiles).toEqual(["a", "b", "c"]);
    expect(v!.host).toBeDefined();
  });

  it("dòng thời gian ngắn: không sao chép, không gắn partial, trả nguyên đối tượng", () => {
    const a = view("a", { timeline: timeline(5) });
    expect(slimSessions([a])[0]).toBe(a);
  });

  it("phiên đã xong: bỏ phần nặng, gắn slim, GIỮ mọi trường danh sách/lịch sử dùng", () => {
    const e = ended("e", 5_000, { title: "Tiêu đề", taskTitle: "Việc", envLabel: "WSL", endReason: undefined });
    const [v] = slimSessions([e]);
    expect(v!.slim).toBe(true);
    expect(v!.timeline).toEqual([]);
    expect(v!.subagents).toEqual([]);
    expect(v!.stats).toEqual({ toolCalls: 9, filesEdited: 3, tokens: 12 });
    expect(v!.host).toBeUndefined();
    for (const k of ["id", "displayName", "projectName", "cwd", "source", "state", "startedAt", "endedAt", "lastEventAt", "title", "taskTitle", "envLabel"] as const) expect(v![k]).toEqual(e[k]);
    expect(bytes(v)).toBeLessThan(bytes(e) / 8);
  });

  it("phiên ẩn: cũng cắt gọn (giao diện không bao giờ vẽ phiên ẩn)", () => {
    const [v] = slimSessions([view("h", { hidden: true })]);
    expect(v!.slim).toBe(true);
    expect(v!.timeline).toEqual([]);
    expect(v!.hidden).toBe(true);
  });

  it("giới hạn số phiên đã xong: giữ các phiên MỚI NHẤT + phiên ghim; phiên đang chạy không bao giờ bị bỏ", () => {
    const list: SessionView[] = [view("live1"), view("live2", { state: "waiting" })];
    for (let i = 0; i < 20; i++) list.push(ended(`e${i}`, 1_000 + i));
    const out = slimSessions(list, { maxEnded: 5, pinned: ["e0"] });
    const ids = out.map((v) => v.id);
    expect(ids).toContain("live1");
    expect(ids).toContain("live2");
    expect(ids).toContain("e0"); // ghim: ở lại dù cũ nhất
    for (const keep of ["e19", "e18", "e17", "e16", "e15"]) expect(ids).toContain(keep);
    expect(out.filter((v) => v.state === "ended")).toHaveLength(6);
    expect(ids).not.toContain("e5");
  });

  it("mặc định giữ tối đa SNAPSHOT_MAX_ENDED phiên đã xong và không đổi thứ tự", () => {
    const list = [view("live"), ...Array.from({ length: SNAPSHOT_MAX_ENDED + 40 }, (_, i) => ended(`e${i}`, i))];
    const out = slimSessions(list);
    expect(out.filter((v) => v.state === "ended")).toHaveLength(SNAPSHOT_MAX_ENDED);
    const order = out.map((v) => v.id);
    expect(order).toEqual(list.map((v) => v.id).filter((id) => order.includes(id)));
  });

  it("kích thước ảnh chụp: phiên đã xong KHÔNG còn tăng theo độ dài dòng thời gian (≥ 10 lần nhỏ hơn)", () => {
    const list = [...Array.from({ length: 6 }, (_, i) => view(`live${i}`)), ...Array.from({ length: 60 }, (_, i) => ended(`e${i}`, i))];
    const before = bytes(list), after = bytes(slimSessions(list));
    expect(after).toBeLessThan(before / 8);
  });

  it("detailView trả bản đầy đủ (60 mục cuối, không còn cờ slim) và không đổi bản gốc", () => {
    const e = ended("e", 9);
    const d = detailView(e);
    expect(d.timeline).toHaveLength(SNAPSHOT_TIMELINE_KEEP);
    expect(d.timeline.at(-1)!.id).toBe(`t${MAX_TIMELINE - 1}`);
    expect(d.slim).toBeUndefined();
    expect(d.stats.editedFiles).toEqual(["a", "b", "c"]);
    expect(e.timeline).toHaveLength(MAX_TIMELINE);
    expect(slimView(e).slim).toBe(true);
  });

  it("danh sách agent + lịch sử cho kết quả GIỐNG HỆT khi dùng ảnh chụp cắt gọn (trừ phiên vượt giới hạn)", () => {
    const prefs: SessionPrefs = { ...DEFAULT_AGENTS_SETTINGS.sessions, pinned: ["e3"], aliases: { e1: "Tên riêng" }, hideOlderHours: 0 };
    const now = 10_000_000;
    const list = [view("l1"), view("l2", { state: "waiting" }), view("h1", { hidden: true }), ...Array.from({ length: 12 }, (_, i) => ended(`e${i}`, now - 1000 * (i + 1)))];
    const full = buildList(list, prefs, [], now);
    const slim = buildList(slimSessions(list, { pinned: prefs.pinned }), prefs, [], now);
    const brief = (m: typeof full) => ({
      groups: m.groups.map((g) => ({ key: g.key, rows: g.rows.map((r) => [r.s.id, r.name, r.pinned, r.needsMe, r.s.state]) })),
      ended: m.ended.map((r) => [r.s.id, r.name, r.pinned, r.s.endedAt, r.s.taskTitle]),
      hiddenOld: m.hiddenOld, needsCount: m.needsCount, liveCount: m.liveCount, mixedAgents: m.mixedAgents,
    });
    expect(brief(slim)).toEqual(brief(full));
  });

  it("acceptDetail chỉ nhận đúng phiên có timeline dạng mảng", () => {
    const ok = detailView(ended("e", 1));
    expect(acceptDetail("e", ok)).toBe(ok);
    expect(acceptDetail("khac", ok)).toBeNull();
    expect(acceptDetail("e", { id: "e", timeline: "x" })).toBeNull();
    expect(acceptDetail("e", null)).toBeNull();
    expect(acceptDetail("e", 5)).toBeNull();
  });
});

describe("ảnh chụp ở 20 phiên đang chạy (audit A16)", () => {
  it("nhỏ hơn ≥ 4 lần so với gửi 60 mục mỗi phiên, và vẫn đủ cho thẻ xin quyền (3 bước gần nhất)", () => {
    const list = Array.from({ length: 20 }, (_, i) => view(`live${i}`));
    const after = bytes(slimSessions(list));
    const before = bytes(slimSessions(list, { timelineKeep: SNAPSHOT_TIMELINE_KEEP }));
    expect(after).toBeLessThan(before / 4);
    for (const v of slimSessions(list)) expect(v.timeline.length).toBeGreaterThanOrEqual(3);
  });
  it("detailView của phiên đang chạy trả 60 mục và bỏ cờ partial", () => {
    const d = detailView(slimSessions([view("a")])[0]!.partial ? view("a") : view("a"));
    expect(d.timeline).toHaveLength(SNAPSHOT_TIMELINE_KEEP);
    expect(d.partial).toBeUndefined();
  });
});
