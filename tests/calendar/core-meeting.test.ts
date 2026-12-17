import { describe, expect, it } from "vitest";
import type { MeetingStateInput } from "../../src/core/calendar-types";
import { learnNotMeeting, meetingState } from "../../src/core/calendar-meeting";

const MIN = 60_000;
const NOW = Date.parse("2026-12-16T02:00:00Z");
type Ev = MeetingStateInput["items"][number];

function ev(o: Partial<Ev> & { uid?: string } = {}): Ev {
  const uid = o.uid ?? "u1";
  const start = o.start ?? NOW - 10 * MIN;
  return { key: `c1|${uid}|${start}`, uid, calId: "c1", start, end: start + 30 * MIN, allDay: false, busy: true, ...o };
}
const input = (items: Ev[], o: Partial<MeetingStateInput> = {}): MeetingStateInput =>
  ({ now: NOW, items, callActive: false, notMeeting: new Set(), learnedNotMeeting: new Set(), ...o });

describe("meetingState: bảng tín hiệu", () => {
  it("không có gì → none", () => {
    expect(meetingState(input([]))).toEqual({ certainty: "none", reason: "none" });
  });
  it("lịch bận, đã chấp nhận, đang diễn ra → possible (calendar), kèm khóa", () => {
    const e = ev({ response: "accepted" });
    expect(meetingState(input([e]))).toEqual({ certainty: "possible", key: e.key, reason: "calendar" });
  });
  it("response 'none' (không biết) hoặc thiếu coi như đã chấp nhận", () => {
    expect(meetingState(input([ev({ response: "none" })])).certainty).toBe("possible");
    expect(meetingState(input([ev()])).certainty).toBe("possible");
  });
  it("chỉ mic/camera → possible (call), không có khóa", () => {
    expect(meetingState(input([], { callActive: true }))).toEqual({ certainty: "possible", reason: "call" });
  });
  it("lịch + mic/camera → certain (both), kèm khóa", () => {
    const e = ev({ response: "accepted" });
    expect(meetingState(input([e], { callActive: true }))).toEqual({ certainty: "certain", key: e.key, reason: "both" });
  });
  it("sự kiện rảnh, cả ngày, ngoài khoảng giờ không tính; kết thúc loại trừ, bắt đầu bao gồm", () => {
    expect(meetingState(input([ev({ busy: false })])).certainty).toBe("none");
    expect(meetingState(input([ev({ allDay: true, start: NOW - 60 * MIN, end: NOW + 600 * MIN })])).certainty).toBe("none");
    expect(meetingState(input([ev({ start: NOW + MIN })])).certainty).toBe("none");
    expect(meetingState(input([ev({ start: NOW - 30 * MIN, end: NOW })])).certainty).toBe("none");
    expect(meetingState(input([ev({ start: NOW, end: NOW + MIN })])).certainty).toBe("possible");
  });
  it("đã từ chối, tentative, chưa trả lời không tính; STATUS:TENTATIVE chỉ qua nếu đã chấp nhận", () => {
    for (const response of ["declined", "tentative", "needsAction"] as const) {
      expect(meetingState(input([ev({ response })])).certainty, response).toBe("none");
      expect(meetingState(input([ev({ response })], { callActive: true })).reason, response).toBe("call");
    }
    expect(meetingState(input([ev({ tentative: true })])).certainty).toBe("none");
    expect(meetingState(input([ev({ tentative: true, response: "accepted" })])).certainty).toBe("possible");
  });
  it("nhiều sự kiện: ưu tiên có link họp, rồi bắt đầu muộn nhất; bỏ qua sự kiện không đủ điều kiện", () => {
    const a = ev({ uid: "a", start: NOW - 20 * MIN });
    const b = ev({ uid: "b", start: NOW - 5 * MIN });
    const c = ev({ uid: "c", start: NOW - 25 * MIN, join: { url: "https://zoom.us/j/1" } });
    const d = ev({ uid: "d", start: NOW - 1 * MIN, response: "declined", join: { url: "https://zoom.us/j/2" } });
    expect(meetingState(input([a, b, c, d])).key).toBe(c.key);
    expect(meetingState(input([a, b, d])).key).toBe(b.key);
  });
});

describe("meetingState: 'Tôi không họp' và học", () => {
  it("notMeeting: lịch bị bỏ; còn mic thì chỉ possible (call)", () => {
    const e = ev();
    expect(meetingState(input([e], { notMeeting: new Set([e.key]) }))).toEqual({ certainty: "none", reason: "none" });
    expect(meetingState(input([e], { notMeeting: new Set([e.key]), callActive: true }))).toEqual({ certainty: "possible", reason: "call" });
  });
  it("notMeeting một sự kiện thì sự kiện khác vẫn tính", () => {
    const a = ev({ uid: "a", start: NOW - 5 * MIN }), b = ev({ uid: "b", start: NOW - 20 * MIN });
    expect(meetingState(input([a, b], { notMeeting: new Set([a.key]) })).key).toBe(b.key);
  });
  it("đã học (calId|uid): lịch một mình → none; có mic → chỉ possible (both), không certain", () => {
    const e = ev();
    const learned = new Set(["c1|u1"]);
    expect(meetingState(input([e], { learnedNotMeeting: learned })).certainty).toBe("none");
    expect(meetingState(input([e], { learnedNotMeeting: learned, callActive: true }))).toEqual({ certainty: "possible", key: e.key, reason: "both" });
    expect(meetingState(input([e], { learnedNotMeeting: new Set(["c1|khac"]), callActive: true })).certainty).toBe("certain");
  });
  it("hàm thuần: không đổi đầu vào", () => {
    const items = [ev()];
    const s = JSON.stringify(items);
    const nm = new Set<string>(), ln = new Set<string>();
    meetingState(input(items, { notMeeting: nm, learnedNotMeeting: ln }));
    expect(JSON.stringify(items)).toBe(s);
    expect(nm.size + ln.size).toBe(0);
  });
});

describe("learnNotMeeting", () => {
  it("đếm theo calId|uid; đủ ngưỡng (mặc định 2) mới thuộc tập đã học", () => {
    const counts = new Map<string, number>();
    expect([...learnNotMeeting(counts, "c1|u1")]).toEqual([]);
    expect(counts.get("c1|u1")).toBe(1);
    expect([...learnNotMeeting(counts, "c1|u1")]).toEqual(["c1|u1"]);
    expect([...learnNotMeeting(counts, "c1|u2")]).toEqual(["c1|u1"]);
  });
  it("nhận cả khóa sự kiện calId|uid|giờ: các lần lặp khác giờ cộng dồn vào cùng uid", () => {
    const counts = new Map<string, number>();
    learnNotMeeting(counts, `c1|weekly|${NOW}`);
    const learned = learnNotMeeting(counts, `c1|weekly|${NOW + 7 * 86_400_000}`);
    expect([...learned]).toEqual(["c1|weekly"]);
    expect([...counts.keys()]).toEqual(["c1|weekly"]);
  });
  it("ngưỡng tùy chỉnh; ngưỡng <1 coi là 1", () => {
    const counts = new Map<string, number>();
    expect(learnNotMeeting(counts, "c|a", 3).size).toBe(0);
    expect(learnNotMeeting(counts, "c|a", 3).size).toBe(0);
    expect(learnNotMeeting(counts, "c|a", 3).size).toBe(1);
    expect(learnNotMeeting(new Map(), "c|z", 0).size).toBe(1);
  });
  it("kết quả đưa thẳng vào meetingState làm giảm mức", () => {
    const counts = new Map<string, number>();
    const e = ev({ uid: "daily" });
    learnNotMeeting(counts, e.key); const learned = learnNotMeeting(counts, e.key);
    expect(meetingState(input([e], { learnedNotMeeting: learned, callActive: true })).certainty).toBe("possible");
  });
});
