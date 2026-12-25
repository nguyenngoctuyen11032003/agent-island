import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bubbleOn, bubblePhase, reopenView, sessionNews, typedDecision } from "../../src/core/bubble";
import { DEFAULT_ORB_CHAT, parseOrbChatSettings } from "../../src/core/orb-chat";
import { setDoneSilence, silenceFor } from "../../src/core/stt-turn";

const on = { loaded: true, persist: true, assistant: true, away: false, hidden: false };
const idle = { control: "idle" as const, mic: "idle" as const, live: false, busy: false, speaking: false, task: false, failed: false };

describe("bóng nhỏ: khi nào hiện", () => {
  it("chỉ khi đã nạp, bật công tắc, có trợ lý, không đang mở island, không bị ẩn", () => {
    expect(bubbleOn(on)).toBe(true);
    for (const k of ["loaded", "persist", "assistant"] as const) expect(bubbleOn({ ...on, [k]: false }), k).toBe(false);
    for (const k of ["away", "hidden"] as const) expect(bubbleOn({ ...on, [k]: true }), k).toBe(false);
  });
});

describe("bóng nhỏ: trạng thái ghi trên viên", () => {
  it("nghỉ, mở mic, nghe, mic liên tục giữa hai lượt, nghĩ, nói, làm việc", () => {
    expect(bubblePhase(idle)).toBe("idle");
    expect(bubblePhase({ ...idle, mic: "opening" })).toBe("opening");
    expect(bubblePhase({ ...idle, mic: "listening" })).toBe("listening");
    expect(bubblePhase({ ...idle, live: true })).toBe("open");
    expect(bubblePhase({ ...idle, mic: "transcribing" })).toBe("thinking");
    expect(bubblePhase({ ...idle, busy: true })).toBe("thinking");
    expect(bubblePhase({ ...idle, speaking: true, busy: true })).toBe("speaking");
    expect(bubblePhase({ ...idle, task: true })).toBe("working");
  });
  it("mic đang mở luôn được ưu tiên hiển thị, kể cả khi đang có việc chạy", () => {
    expect(bubblePhase({ ...idle, mic: "listening", task: true })).toBe("listening");
  });
  it("đang điều khiển máy và lỗi", () => {
    expect(bubblePhase({ ...idle, control: "working" })).toBe("controlling");
    expect(bubblePhase({ ...idle, control: "paused" })).toBe("paused");
    expect(bubblePhase({ ...idle, control: "working", mic: "listening" })).toBe("listening");
    expect(bubblePhase({ ...idle, failed: true })).toBe("error");
  });
});

describe("bóng nhỏ: gõ để trả lời thẻ quyền", () => {
  const perm = { danger: false, truncated: false, questions: undefined };
  it("câu duyệt / từ chối rõ ràng áp cho thẻ đơn giản", () => {
    expect(typedDecision("đồng ý", perm)).toBe("allow");
    expect(typedDecision("bỏ qua", perm)).toBe("deny");
    expect(typedDecision("làm giúp tôi việc khác", perm)).toBeNull();
    expect(typedDecision("ok", perm)).toBeNull();
  });
  it("thẻ nguy hiểm, bị cắt, có câu hỏi hoặc không có thẻ: không bao giờ duyệt bằng chữ", () => {
    expect(typedDecision("đồng ý", { ...perm, danger: true })).toBeNull();
    expect(typedDecision("đồng ý", { ...perm, truncated: true })).toBeNull();
    expect(typedDecision("đồng ý", { ...perm, questions: [{}] as never })).toBeNull();
    expect(typedDecision("đồng ý", undefined)).toBeNull();
  });
});

describe("cài đặt bóng nhỏ", () => {
  it("mặc định bật, giữ lựa chọn tắt, giá trị rác về mặc định", () => {
    expect(DEFAULT_ORB_CHAT.persist).toBe(true);
    expect(DEFAULT_ORB_CHAT.quickEnd).toBe(true);
    expect(DEFAULT_ORB_CHAT.rate).toBe(115);
    expect(parseOrbChatSettings({ persist: false, quickEnd: false, rate: 130 })).toMatchObject({ persist: false, quickEnd: false, rate: 130 });
    expect(parseOrbChatSettings({ persist: "x", rate: 9 })).toMatchObject({ persist: true, rate: 115 });
  });
});

describe("kết thúc câu nhanh", () => {
  it("câu trọn vẹn chờ 0,9 giây khi bật; câu dở dang vẫn chờ lâu; tắt thì về 1,1 giây", () => {
    setDoneSilence(true);
    expect(silenceFor("Mở trình duyệt giúp tôi.")).toBe(900);
    expect(silenceFor("Tôi muốn bạn mở và")).toBe(2300);
    setDoneSilence(false);
    expect(silenceFor("Mở trình duyệt giúp tôi.")).toBe(1100);
  });
});

describe("bóng nhỏ: báo phiên agent vừa xong hoặc cần bạn", () => {
  const s = (id: string, state: string, over: object = {}) => ({ id, state, projectName: "web", ...over }) as never;
  it("chỉ báo lúc CHUYỂN trạng thái; phiên đã xong sẵn lúc mở app, phiên ẩn, việc nền còn chạy thì không", () => {
    const first = sessionNews(undefined, [s("a", "done")], true);
    expect(first.news).toBeNull();
    const run = sessionNews(first.seen, [s("a", "running")], true);
    expect(run.news).toBeNull();
    expect(sessionNews(run.seen, [s("a", "done")], true).news).toBe("web: đã xong");
    expect(sessionNews(run.seen, [s("a", "waiting")], false).news).toBe("web: needs you");
    expect(sessionNews(run.seen, [s("a", "done", { hidden: true })], true).news).toBeNull();
    expect(sessionNews(run.seen, [s("a", "done", { background: [{ id: "x", type: "shell", since: 1 }] })], true).news).toBeNull();
  });
});

describe("bóng nhỏ: cửa sổ không thu về được", () => {
  it("bỏ bóng, giữ viên thuốc", () => {
    expect(bubbleOn({ ...on, failed: true })).toBe(false);
  });
});

describe("bóng nhỏ: trang mở ra khi bung island", () => {
  const last = { view: "system", at: 1000 };
  it("về đúng tab đã chọn trong ân hạn, quá hạn hoặc chưa có thì trang chủ", () => {
    expect(reopenView(last, 2000, 15_000, false)).toBe("system");
    expect(reopenView(last, 20_000, 15_000, false)).toBe("home");
    expect(reopenView(null, 2000, 15_000, false)).toBe("home");
  });
  it("trợ lý đang nói chuyện hay còn câu chưa xem thì mở Trợ lý", () => {
    expect(reopenView(last, 2000, 15_000, true)).toBe("assistant");
  });
});

describe("bóng nhỏ: nối dây trong App", () => {
  const app = readFileSync("src/renderer/App.tsx", "utf8");
  it("cửa sổ không thu về được thì đánh dấu hỏng", () => {
    expect(app).toMatch(/orb\.phase === "orb" && !orb\.view\.windowed\) \{ setMiniFailed\(true\)/);
    expect(app).toContain("failed: miniFailed");
  });
  it("nút Xem thẻ quyền mở tab Agent", () => {
    expect(app).toMatch(/if \(snap\.permissions\.length\) setView\("agents"\); expandFromOrb\("review"\)/);
  });
  it("chấm tròn và phím tắt bung/thu khôi phục tab", () => {
    expect(app).toContain('restoreTab(); expandFromOrb("click")');
    expect(app).toContain("if (miniRef.current) restoreTab(); if (orbUi.current.active) leaveOrb(); pin(");
  });
  it("phím tắt tập trung rời bóng trước khi ghim", () => {
    const body = app.slice(app.indexOf("useFocusMode((on)"), app.indexOf("const setContent"));
    expect(body.indexOf("leaveOrb()")).toBeGreaterThan(-1);
    expect(body.indexOf("leaveOrb()")).toBeLessThan(body.indexOf('pin("pin-hard")'));
  });
});
