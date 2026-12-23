import { describe, expect, it } from "vitest";
import { createClipPersist } from "../../src/main/clip/persist";
import { fakeBox, memFs } from "./helpers";

const item = (id: number) => ({ id, text: `mục ${id}`, ts: 1, pinned: false });
const aside = (files: Map<string, Buffer>) => [...files.keys()].filter((k) => k.startsWith("clip.bin.unreadable-"));

describe("clip.bin mã hóa bằng khóa của hồ sơ khác", () => {
  it("lần lưu đầu chép nguyên văn tệp không mở được sang tên riêng, rồi mới ghi; chỉ chép một lần", () => {
    const m = memFs();
    const foreign = Buffer.from("KHOA-KHAC-0123456789");
    m.files.set("clip.bin", foreign);
    const p = createClipPersist({ file: "clip.bin", box: fakeBox(), fs: m.fs });
    expect(p.load()).toEqual([]);
    expect(p.save([item(1)])).toBe(true);
    expect(p.save([item(1), item(2)])).toBe(true);
    expect(aside(m.files).map((k) => m.files.get(k)!.equals(foreign))).toEqual([true]);
    expect(p.load().map((i) => i.id)).toEqual([1, 2]);
  });

  it("tệp mở được thì không sinh bản chép nào", () => {
    const m = memFs();
    createClipPersist({ file: "clip.bin", box: fakeBox(), fs: m.fs }).save([item(1)]);
    createClipPersist({ file: "clip.bin", box: fakeBox(), fs: m.fs }).save([item(2)]);
    expect(aside(m.files)).toEqual([]);
  });
});
