import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ClipItem } from "../../../src/core/m8-types";
import { createClipPersist, nodeClipFs } from "../../../src/main/clip/persist";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { fakeBox } from "../../clip/helpers";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-clip-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
const item = (id: number, text: string): ClipItem => ({ id, text, ts: 1000 + id, pinned: false });

describe("clip persist + safe-fs (fs thật, hộp mã hóa giả)", () => {
  const mk = () => { const file = join(dir, "clip.bin"); return { file, p: createClipPersist({ file, box: fakeBox(), fs: nodeClipFs }) }; };

  it("ghi → đọc; lần 2 tạo .bak (cũng đã mã hóa, không có bản rõ); remove xóa cả .bak/.tmp (không để lại lịch sử)", () => {
    const { file, p } = mk();
    expect(p.save([item(1, "bí mật một")])).toBe(true);
    expect(p.save([item(1, "bí mật một"), item(2, "bí mật hai")])).toBe(true);
    expect(p.load().map((x) => x.id)).toEqual([1, 2]);
    expect(readFileSync(`${file}.bak`).toString("latin1")).not.toContain("bí mật");
    expect(readFileSync(file).toString("latin1")).not.toContain("bí mật");
    p.remove();
    expect(existsSync(file)).toBe(false); expect(existsSync(`${file}.bak`)).toBe(false);
  });
  it("file chính cụt ở nhiều vị trí / rỗng / rác → nạp từ .bak và báo", () => {
    const { file, p } = mk();
    p.save([item(1, "một")]); p.save([item(1, "một"), item(2, "hai")]);
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    for (let k = 0; k < full.length; k++) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const got = p.load();
      expect(got.map((x) => x.id), `cắt ${k}`).toEqual([1]);
      expect(recentRecoveries()[0]).toMatchObject({ label: "clip", kind: "restored" });
    }
    writeFileSync(file, Buffer.from("rác không giải mã được")); expect(p.load().map((x) => x.id)).toEqual([1]);
  });
  it("hỏng cả hai: [] và báo 'lost'; chưa có file: [] và KHÔNG báo", () => {
    const { file, p } = mk();
    expect(p.load()).toEqual([]); expect(recentRecoveries()).toEqual([]);
    writeFileSync(file, "x"); writeFileSync(`${file}.bak`, "y");
    expect(p.load()).toEqual([]);
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
  });
  it("file chính hỏng KHÔNG đè .bak tốt khi lưu tiếp (chỉ xoay khi còn giải mã được)", () => {
    const { file, p } = mk();
    p.save([item(1, "một")]); p.save([item(1, "một"), item(2, "hai")]);
    const goodBak = readFileSync(`${file}.bak`);
    writeFileSync(file, Buffer.from("hỏng nặng"));
    p.save([item(9, "mới")]);
    expect(readFileSync(`${file}.bak`).equals(goodBak)).toBe(true);
  });
  it("không có khóa mã hóa: không ghi gì ra đĩa", () => {
    const file = join(dir, "clip.bin");
    const p = createClipPersist({ file, box: fakeBox(false), fs: nodeClipFs });
    expect(p.save([item(1, "x")])).toBe(false); expect(existsSync(file)).toBe(false);
  });
});
