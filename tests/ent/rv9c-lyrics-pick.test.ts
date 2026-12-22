import { describe, expect, it } from "vitest";
import { pickBest, type LyricsRecord } from "../../src/core/lyrics-lrc";

const rec = (artistName: string, id: number): LyricsRecord => ({ id, trackName: "Hello", artistName, duration: 200, syncedLyrics: "[00:01.00] hi", plainLyrics: null, instrumental: false });

describe("rv9c: pickBest với artistName rỗng", () => {
  it("bản ghi không có nghệ sĩ không khớp mọi nghệ sĩ; bản đúng nghệ sĩ được ưu tiên chọn", () => {
    expect(pickBest([rec("", 1)], "Hello", "Adele", 200)).toBeUndefined();
    expect(pickBest([rec("", 1), rec("Adele", 2)], "Hello", "Adele", 200)?.id).toBe(2);
  });
  it("khi người nghe không biết nghệ sĩ thì vẫn chọn được", () => {
    expect(pickBest([rec("", 1)], "Hello", "", 200)?.id).toBe(1);
  });
});
