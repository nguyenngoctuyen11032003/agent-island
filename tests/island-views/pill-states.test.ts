// Viên thuốc gọn: từng trạng thái hiện đúng thứ (chưa đọc, một vòng, đã xem, câu hỏi/lỗi, hoạt động chính không phải agent) và các hàm đếm đi kèm.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Activity } from "../../src/core/activity";
import { buildBoard } from "../../src/core/agent-board";
import { buildRoster } from "../../src/core/agent-roster";
import type { SessionView } from "../../src/core/types";
import { mergeNeeds, type BadgeChip } from "../../src/renderer/agents/roster/model";
import { primeAppIcon } from "../../src/renderer/AppIcon";
import { actionText, countedSessions, counts } from "../../src/renderer/format";
import { t, type Key } from "../../src/renderer/i18n";
import { InboxBadge, noteUnread } from "../../src/renderer/inbox/InboxBadge";
import { Pill } from "../../src/renderer/Pill";

// useLiveMotion đọc document ngay lúc vẽ.
vi.stubGlobal("document", { hidden: false, visibilityState: "visible", documentElement: { dataset: {}, getAttribute: () => null }, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} });

const NOW = 1_000_000_000;
let sid = 0;
const session = (state: SessionView["state"], over: Partial<SessionView> = {}): SessionView => ({
  id: `s${++sid}`, projectName: `p${sid}`, displayName: `p${sid}`, cwd: `C:\\work\\p${sid}`, source: "cli", state,
  startedAt: NOW - 600_000, lastEventAt: NOW - 5_000, timeline: [], subagents: [], stats: { toolCalls: 1, filesEdited: 0 }, ...over,
});
const asked = () => session("done", { doneAt: NOW - 60_000, followUp: { at: NOW - 60_000, kind: "question", excerpt: "?" } });
const seenDone = () => session("done", { doneAt: NOW - 60_000, seenAt: NOW - 1000 });
const activity = (moduleId: string, key: string, over: object = {}): Activity => ({ moduleId, key, priority: 1, persistent: true, createdAt: 1, summary: { icon: "timer", text: "24:00", tone: "info" }, ...over }) as Activity;

function pill(o: { sessions?: SessionView[]; primary?: Activity; unread?: number; icon?: string }): string {
  const sessions = o.sessions ?? [];
  const roster = buildRoster(sessions, [], NOW);
  const board = buildBoard(sessions, roster, NOW);
  const trailing = h(InboxBadge, { className: "inb-pill", counts: o.unread ? { unread: o.unread } as never : undefined });
  return renderToStaticMarkup(h(Pill, { arb: { primary: o.primary, overflow: 0 } as never, sessions, dnd: false, now: NOW, onOpen: () => {}, roster, board, trailing, unread: o.unread ?? 0, unreadIconKey: o.icon }));
}

describe("viên thuốc: chỉ có tin chưa đọc", () => {
  it("không vạch mờ; icon app gửi ở đầu kia, app không có icon thì chỉ còn chip", () => {
    primeAppIcon("t-co", { url: "data:image/png;base64,AAAA" });
    primeAppIcon("t-khong", {});
    const co = pill({ unread: 3, icon: "t-co" });
    expect(co).toMatch(/class="pill-sender"[^>]*><img/);
    expect(co).toContain("inb-pill");
    expect(co).not.toContain("pill-empty");
    for (const out of [pill({ unread: 3 }), pill({ unread: 3, icon: "t-khong" })]) {
      expect(out).not.toContain("pill-sender");
      expect(out).not.toContain("pill-empty");
      expect(out).toContain("inb-pill");
    }
  });
  it("đang chờ ảnh thì giữ ô trống (chip không xê dịch khi ảnh tới)", () => {
    expect(pill({ unread: 1, icon: "t-dang-cho" })).toMatch(/class="pill-sender"[^>]*><\/span>/);
  });
  it("không có gì cả: đúng một vạch mờ", () => {
    expect(pill({})).toContain("pill-empty");
  });
});

describe("viên thuốc: trạng thái agent", () => {
  it("một vòng duy nhất và không có tin: thêm đầu trái là nơi chạy, dù ô hộp thư vẫn được truyền vào", () => {
    const out = pill({ sessions: [session("done", { doneAt: NOW - 60_000 })] });
    expect(out).toContain("has-lead");
    expect(out).toContain("pill-lead");
  });
  it("lượt xong đã xem không còn vòng đã xong, chỉ còn trong số phiên đang mở", () => {
    const out = pill({ sessions: [seenDone()] });
    expect(out).toMatch(/pill-total.*<b>1<\/b>/);
    expect(out).not.toContain("is-done");
  });
  it("số phiên đang mở: đang chạy + đã xem xong + rảnh = 3, kể cả khi có hoạt động chính", () => {
    const sessions = [session("running", { turnStartedAt: NOW - 1000 }), seenDone(), session("idle")];
    for (const primary of [undefined, activity("pomodoro", "timer")]) expect(pill({ sessions, ...(primary ? { primary } : {}) })).toMatch(/pill-total.*<b>3<\/b>/);
    expect(pill({ sessions: [session("idle")] })).not.toContain("pill-total");
  });
  it("phiên đang hỏi lại (không phải hoạt động): chip cần bạn, không vẽ thành đã xong", () => {
    const out = pill({ sessions: [asked()] });
    expect(out).toContain('data-kind="needs"');
    expect(out).not.toContain("is-done");
  });
  it("hoạt động chính không phải agent: vẫn thấy câu hỏi và kết quả chưa xem", () => {
    const sessions = [asked(), session("done", { doneAt: NOW - 60_000 })];
    const out = pill({ sessions, primary: activity("pomodoro", "timer") });
    expect(out).toMatch(/class="pill-agents".*data-kind="needs".*data-kind="done"/);
    expect(pill({ sessions, primary: activity("agents", "running") })).not.toContain("pill-agents");
  });
});

describe("đếm và lời chờ (format.ts)", () => {
  it("bỏ lượt đã xem và phiên chạy nền; phiên nền đang chờ bạn vẫn đếm", () => {
    const bg = { host: { attended: false } } as Partial<SessionView>;
    const list = [seenDone(), session("running", bg), session("waiting", bg), session("ended"), session("running", { hidden: true }), session("running")];
    expect(countedSessions(list).map((s) => s.state)).toEqual(["waiting", "running"]);
    expect(counts(list)).toEqual([["waiting", 1], ["running", 1]]);
  });
  it('"Xin quyền: <công cụ>" theo ngôn ngữ giao diện; lời khác giữ nguyên', () => {
    const say = (lang: "vi" | "en", waitingMessage: string) => actionText(session("waiting", { waitingMessage }), NOW, (k: Key) => t(lang, k));
    expect(say("en", "Xin quyền: Bash")).toBe("Needs your approval: Bash");
    expect(say("vi", "Xin quyền: Bash")).toBe("Cần bạn duyệt: Bash");
    expect(say("en", "Xin quyền: AskUserQuestion")).toBe("Needs your approval");
    expect(say("en", "Claude is waiting for your input")).toBe("Claude is waiting for your input");
  });
});

describe("chip trên viên", () => {
  const need = (reason: string, count: number): BadgeChip => ({ id: `needs:${reason}`, kind: "needs", icon: "input", count, label: reason }) as BadgeChip;
  const done: BadgeChip = { id: "done", kind: "done", icon: "done", count: 1, label: "done" } as BadgeChip;
  it("tới 3 lý do giữ từng chip; nhiều hơn gộp một chip, số là tổng và nhãn đủ từng lý do", () => {
    const three = [need("permission", 1), need("question", 1), need("plan", 1), done];
    expect(mergeNeeds(three)).toEqual(three);
    const merged = mergeNeeds([need("permission", 2), need("question", 1), need("plan", 1), need("error", 1), done]);
    expect(merged.map((c) => [c.id, c.count])).toEqual([["needs:all", 5], ["done", 1]]);
    expect(merged[0]!.label).toBe("permission, question, plan, error");
  });
  it("huy hiệu hộp thư chỉ nảy khi số TĂNG (lần đầu sau khi mở app không tính)", () => {
    expect([noteUnread(2), noteUnread(3), noteUnread(3), noteUnread(1), noteUnread(2)]).toEqual([false, true, false, false, true]);
  });
});

describe("tự bung khi rê chuột (App)", () => {
  it("đo lại khung đích trước khi bung: khung đã co khỏi con trỏ thì bỏ", () => {
    const app = readFileSync(join(__dirname, "../../src/renderer/App.tsx"), "utf8");
    expect(app).toMatch(/!insideIsland\(frame, [^)]*\)[^\n]*return;[^\n]*\n\s*setHoverOpen\(inside\)/);
  });
});
