// Vị trí nhạc từ timeline của Windows (core/media-timeline.ts): ảnh chụp cũ không được làm đồng hồ chạy lại, chưa rõ thì nói là chưa rõ.
import { describe, expect, it } from "vitest";
import { nextAnchor, skipSleep, type TimelineReading } from "../src/core/media-timeline";
import { positionAt } from "../src/core/lyrics-lrc";

const T = 1_000_000;
const playing = (o: Partial<TimelineReading> = {}): TimelineReading => ({ title: "A", status: "Playing", pos: 30, dur: 200, upd: T - 5000, ...o });

describe("mốc vị trí đang phát", () => {
  it("đang phát: cộng thời gian từ lúc trình phát ghi mốc, theo tốc độ phát", () => {
    expect(positionAt(nextAnchor(undefined, playing(), T), T)).toBe(35);
    expect(positionAt(nextAnchor(undefined, playing({ rate: 2 }), T), T)).toBe(40);
  });
  it("gửi lại đúng ảnh chụp đó thì không quay về đầu; dừng mà không có mốc mới thì chốt tại chỗ", () => {
    const a = nextAnchor(undefined, playing(), T);
    const b = nextAnchor(a, playing(), T + 10_000);
    expect(positionAt(b, T + 10_000)).toBe(45);
    const c = nextAnchor(b, playing({ status: "Paused" }), T + 20_000);
    expect([c.pos, positionAt(c, T + 60_000)]).toEqual([55, 55]);
  });
  it("đổi bài mà ảnh chụp còn của bài trước, hay Windows chưa ghi gì: chưa rõ vị trí", () => {
    const a = nextAnchor(undefined, playing(), T);
    expect(nextAnchor(a, playing({ title: "B" }), T + 60_000).known).toBe(false);
    expect(nextAnchor(undefined, playing({ pos: 0, upd: 0 }), T).known).toBe(false);
  });
  it("khoảng máy ngủ không tính vào vị trí", () => {
    const a = nextAnchor(undefined, playing(), T);
    expect(positionAt(skipSleep(a, T + 1000, T + 61_000), T + 61_000)).toBe(36);
    expect(skipSleep({ ...a, status: "Paused" }, T + 1000, T + 61_000).at).toBe(a.at);
  });
});
