import { describe, expect, it } from "vitest";
import { cacheKey, lineIndexAt, normalizeTrack, parseLrc, pickBest, positionAt } from "../../src/core/lyrics-lrc";

describe("parseLrc", () => {
  it("đọc dòng có timestamp, bỏ thẻ meta, sắp theo thời gian", () => {
    const r = parseLrc("[ar:Ai đó]\n[ti:Bài]\n[00:12.50]Dòng hai\n[00:01.00]Dòng một\n\nkhông timestamp");
    expect(r.lines).toEqual([{ t: 1, text: "Dòng một" }, { t: 12.5, text: "Dòng hai" }]);
  });
  it("một dòng nhiều timestamp → nhiều dòng", () => {
    const r = parseLrc("[00:10.00][00:30.00][01:00]Điệp khúc");
    expect(r.lines.map((l) => l.t)).toEqual([10, 30, 60]);
    expect(r.lines.every((l) => l.text === "Điệp khúc")).toBe(true);
  });
  it("mili giây 3 chữ số, phút > 59, dấu hai chấm cho phần lẻ", () => {
    const r = parseLrc("[00:01.234]a\n[75:00.00]b\n[00:02:50]c");
    expect(r.lines.map((l) => l.t)).toEqual([1.234, 2.5, 4500]);
  });
  it("áp dụng [offset:] (ms, dương = lời sớm hơn)", () => {
    expect(parseLrc("[offset:+500]\n[00:10.00]x").lines[0]!.t).toBe(9.5);
    expect(parseLrc("[offset:-1000]\n[00:10.00]x").lines[0]!.t).toBe(11);
    expect(parseLrc("[offset:5000]\n[00:01.00]x").lines[0]!.t).toBe(0);
  });
  it("bỏ thẻ word-sync <mm:ss.xx> và khoảng trắng thừa, giữ dòng trống làm khoảng nghỉ", () => {
    const r = parseLrc("[00:01.00]<00:01.00>Xin <00:01.50>chào  \n[00:03.00]");
    expect(r.lines).toEqual([{ t: 1, text: "Xin chào" }, { t: 3, text: "" }]);
  });
  it("chịu được CRLF, BOM, đầu vào rỗng/rác, giới hạn số dòng", () => {
    expect(parseLrc("﻿[00:01.00]a\r\n[00:02.00]b\r\n").lines).toHaveLength(2);
    expect(parseLrc("").lines).toEqual([]);
    expect(parseLrc("[xx:yy]z\n[00:61.00]bad").lines).toEqual([]);
    const many = Array.from({ length: 5000 }, (_, i) => `[00:${String(i % 60).padStart(2, "0")}.00]l`).join("\n");
    expect(parseLrc(many).lines.length).toBeLessThanOrEqual(2000);
  });
});

describe("lineIndexAt / positionAt", () => {
  const lines = parseLrc("[00:01.00]a\n[00:05.00]b\n[00:09.00]c").lines;
  it("trả dòng hiện tại theo vị trí (tìm nhị phân)", () => {
    expect(lineIndexAt(lines, 0)).toBe(-1);
    expect(lineIndexAt(lines, 1)).toBe(0);
    expect(lineIndexAt(lines, 4.99)).toBe(0);
    expect(lineIndexAt(lines, 5)).toBe(1);
    expect(lineIndexAt(lines, 999)).toBe(2);
    expect(lineIndexAt([], 3)).toBe(-1);
  });
  it("nội suy vị trí khi đang phát, đứng yên khi tạm dừng, kẹp theo thời lượng", () => {
    const m = { pos: 10, at: 1000, dur: 12, status: "Playing" };
    expect(positionAt(m, 3000)).toBe(12);
    expect(positionAt({ ...m, dur: 0 }, 3000)).toBe(12);
    expect(positionAt({ ...m, status: "Paused" }, 9000)).toBe(10);
    expect(positionAt(m, 500)).toBe(10);
  });
});

describe("normalizeTrack", () => {
  it("bỏ hậu tố video/remaster/feat, giữ chữ có dấu", () => {
    expect(normalizeTrack("Nơi Này Có Anh (Official Music Video)", "Sơn Tùng M-TP")).toEqual({ title: "Nơi Này Có Anh", artist: "Sơn Tùng M-TP" });
    expect(normalizeTrack("Let It Be - Remastered 2009", "The Beatles")).toEqual({ title: "Let It Be", artist: "The Beatles" });
    expect(normalizeTrack("Song [Lyrics] (feat. B)", "A feat. B")).toEqual({ title: "Song", artist: "A" });
    expect(normalizeTrack("Song (Official Audio) | 4K", "A - Topic")).toEqual({ title: "Song", artist: "A" });
  });
  it("tách 'Nghệ sĩ - Bài' khi nghệ sĩ là kênh VEVO/rỗng", () => {
    expect(normalizeTrack("Adele - Hello (Official Music Video)", "AdeleVEVO")).toEqual({ title: "Hello", artist: "Adele" });
    expect(normalizeTrack("Adele - Hello", "")).toEqual({ title: "Hello", artist: "Adele" });
    expect(normalizeTrack("Hello", "")).toEqual({ title: "Hello", artist: "" });
  });
  it("cắt chuỗi quá dài", () => {
    expect(normalizeTrack("x".repeat(1000), "y".repeat(1000)).title.length).toBeLessThanOrEqual(200);
  });
});

describe("cacheKey / pickBest", () => {
  it("khóa cache không phân biệt hoa thường/khoảng trắng, làm tròn thời lượng, không chứa ký tự đường dẫn", () => {
    const a = cacheKey("Hello ", "ADELE", 295.4);
    expect(a).toBe(cacheKey("hello", "adele", 295));
    expect(a).toMatch(/^[a-f0-9]{32}$/);
  });
  it("chọn bản có lời đồng bộ, thời lượng gần nhất, khớp tên", () => {
    const rs = [
      { id: 1, trackName: "Hello", artistName: "Adele", duration: 300, syncedLyrics: "[00:01.00]a", plainLyrics: "a", instrumental: false },
      { id: 2, trackName: "Hello", artistName: "Adele", duration: 295, syncedLyrics: "[00:01.00]b", plainLyrics: "b", instrumental: false },
      { id: 3, trackName: "Hello", artistName: "Adele", duration: 295, syncedLyrics: null, plainLyrics: "c", instrumental: false },
      { id: 4, trackName: "Goodbye", artistName: "X", duration: 295, syncedLyrics: "[00:01.00]d", plainLyrics: "d", instrumental: false },
    ];
    expect(pickBest(rs, "Hello", "Adele", 295)?.id).toBe(2);
    expect(pickBest(rs, "Hello", "Adele", 0)?.id).toBe(1);
    expect(pickBest(rs.slice(2, 3), "Hello", "Adele", 295)?.id).toBe(3);
    expect(pickBest([rs[3]!], "Hello", "Adele", 295)).toBeUndefined();
    expect(pickBest([{ ...rs[1]!, duration: 330 }], "Hello", "Adele", 295)).toBeUndefined();
    expect(pickBest("rác" as unknown as never[], "a", "b", 1)).toBeUndefined();
  });
});
