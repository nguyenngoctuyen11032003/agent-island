import { describe, expect, it } from "vitest";
import { createClipController } from "../../src/main/clip/controller";
import { createClipPersist } from "../../src/main/clip/persist";
import type { ClipSettings } from "../../src/core/m8-types";
import { clock, fakeBox, fakeTimers, memFs, settings } from "./helpers";

function setup(initial: Partial<ClipSettings> = {}, box: ReturnType<typeof fakeBox> | null = fakeBox()) {
  const c = clock(), tm = fakeTimers(), m = memFs();
  let s = settings(initial);
  const ctl = createClipController({ now: c.now, settings: () => s, ...(box ? { box } : {}), fs: m.fs, file: "clip.bin", setTimer: tm.setTimer, clearTimer: tm.clearTimer });
  const set = (over: Partial<ClipSettings>) => { s = { ...s, ...over }; ctl.applySettings(); };
  ctl.start();
  return { ctl, c, tm, m, set, box };
}

describe("controller: lưu/bỏ qua", () => {
  it("lưu bản copy thường, ghi nhận lý do bỏ qua gần nhất", () => {
    const { ctl } = setup();
    expect(ctl.ingest({ text: "xin chào" }).stored).toBe(true);
    expect(ctl.ingest({ text: "P@ssw0rd!" })).toEqual({ stored: false, reason: "password-like" });
    expect(ctl.status(true).lastSkip).toBe("password-like");
    expect(ctl.list().map((i) => i.text)).toEqual(["xin chào"]);
    expect(ctl.ingest({ text: "hello", formats: ["ExcludeClipboardContentFromMonitorProcessing"] })).toEqual({ stored: false, reason: "private-format" });
    expect(ctl.ingest({ text: "hello 2", app: "KeePass.exe" })).toEqual({ stored: false, reason: "excluded-app" });
    expect(ctl.list().length).toBe(1);
  });
  it("chữ trống: không lưu, không ghi lastSkip", () => {
    const { ctl } = setup();
    ctl.ingest({ text: "   " });
    expect(ctl.status(true).lastSkip).toBeUndefined();
  });
  it("trùng → đưa lên đầu, không nhân đôi", () => {
    const { ctl } = setup();
    ctl.ingest({ text: "a b" }); ctl.ingest({ text: "c d" });
    const r = ctl.ingest({ text: "a b" });
    expect(r.stored && r.created).toBe(false);
    expect(ctl.list().map((i) => i.text)).toEqual(["a b", "c d"]);
  });
  it("tắt: ingest bị từ chối, list rỗng", () => {
    const { ctl } = setup({ enabled: false });
    expect(ctl.ingest({ text: "xin chào" })).toEqual({ stored: false, reason: "disabled" });
    expect(ctl.list()).toEqual([]);
    expect(ctl.status(false)).toMatchObject({ enabled: false, count: 0, watching: false });
  });
  it("ghim, xóa, xóa hết, tìm kiếm", () => {
    const { ctl } = setup();
    ctl.ingest({ text: "một" }); ctl.ingest({ text: "hai" }); ctl.ingest({ text: "ba" });
    const id = ctl.list().find((i) => i.text === "một")!.id;
    expect(ctl.pin(id, true)).toBe(true);
    expect(ctl.list()[0]!.text).toBe("một");
    expect(ctl.status(true)).toMatchObject({ count: 3, pinned: 1 });
    expect(ctl.search("HAI").map((i) => i.text)).toEqual(["hai"]);
    expect(ctl.remove(id)).toBe(true);
    expect(ctl.textOf(id)).toBeUndefined();
    ctl.clear();
    expect(ctl.list()).toEqual([]);
  });
  it("hết hạn theo ttl (đồng hồ giả), mục ghim giữ", () => {
    const { ctl, c } = setup({ ttlMinutes: 10 });
    ctl.ingest({ text: "a b" }); ctl.ingest({ text: "c d" });
    ctl.pin(ctl.list().find((i) => i.text === "a b")!.id, true);
    c.tick(9 * 60_000); ctl.tick();
    expect(ctl.list().length).toBe(2);
    c.tick(60_000); ctl.tick();
    expect(ctl.list().map((i) => i.text)).toEqual(["a b"]);
  });
  it("đổi maxItems/ttl khi đang chạy áp ngay", () => {
    const { ctl, set } = setup({ maxItems: 50 });
    for (const t of ["a b", "c d", "e f", "g h"]) ctl.ingest({ text: t });
    set({ maxItems: 2 });
    expect(ctl.list().map((i) => i.text)).toEqual(["g h", "e f"]);
  });
  it("onChange được gọi khi có thay đổi, hủy đăng ký được", () => {
    const { ctl } = setup();
    let n = 0;
    const off = ctl.onChange(() => { n++; });
    ctl.ingest({ text: "a b" });
    expect(n).toBeGreaterThan(0);
    off(); const before = n; ctl.ingest({ text: "c d" });
    expect(n).toBe(before);
  });
  it("tắt giữa chừng → xóa RAM; stop() cũng xóa RAM", () => {
    const { ctl, set } = setup();
    ctl.ingest({ text: "a b" });
    set({ enabled: false });
    expect(ctl.status(true).count).toBe(0);
    set({ enabled: true });
    ctl.ingest({ text: "c d" });
    ctl.stop();
    expect(ctl.list()).toEqual([]);
  });
});

describe("controller: lưu đĩa mã hóa", () => {
  it("mặc định (persist=false): không bao giờ ghi file", () => {
    const { ctl, tm, m } = setup();
    ctl.ingest({ text: "bí mật nhỏ" });
    tm.run(); ctl.stop();
    expect(m.writes).toEqual([]);
    expect(m.files.size).toBe(0);
    expect(ctl.status(true)).toMatchObject({ persisted: false });
  });
  it("persist=true + có mã hóa: ghi sau độ trễ, file KHÔNG chứa chữ rõ, nạp lại được sau khi khởi động lại", () => {
    const { ctl, tm, m, c, box } = setup({ persist: true });
    ctl.ingest({ text: "nội dung riêng tư của tôi" });
    expect(m.writes.length).toBe(0); // chưa ghi: đang chờ gộp
    expect(tm.pending()).toBe(1);
    tm.run();
    expect(m.writes).toEqual(["clip.bin"]);
    const raw = m.files.get("clip.bin")!;
    expect(raw.toString("utf8")).not.toContain("riêng tư");
    expect(raw.toString("latin1")).not.toContain("private");
    expect(ctl.status(true)).toMatchObject({ persisted: true, encrypted: true, persistWanted: true });
    ctl.stop();
    // Khởi động lại với cùng file
    const tm2 = fakeTimers();
    const again = createClipController({ now: c.now, settings: () => settings({ persist: true }), box, fs: m.fs, file: "clip.bin", setTimer: tm2.setTimer, clearTimer: tm2.clearTimer });
    again.start();
    expect(again.list().map((i) => i.text)).toEqual(["nội dung riêng tư của tôi"]);
  });
  it("nhiều lần sao chép liên tiếp chỉ ghi một lần (gộp)", () => {
    const { ctl, tm, m } = setup({ persist: true });
    for (const t of ["a b", "c d", "e f"]) ctl.ingest({ text: t });
    expect(tm.pending()).toBe(1);
    tm.run();
    expect(m.writes.length).toBe(1);
  });
  it("persist=true nhưng KHÔNG có mã hóa khả dụng → không ghi gì, ngầm giữ RAM, persisted=false", () => {
    for (const box of [null, fakeBox(false)]) {
      const { ctl, tm, m } = setup({ persist: true }, box);
      ctl.ingest({ text: "a b c" });
      tm.run(); ctl.stop();
      expect(m.writes).toEqual([]);
      expect(m.files.size).toBe(0);
      const { ctl: c2 } = setup({ persist: true }, box);
      c2.ingest({ text: "x y" });
      expect(c2.status(true)).toMatchObject({ persisted: false, encrypted: false, persistWanted: true, count: 1 });
    }
  });
  it("file hỏng / sai khóa / sai phiên bản → bỏ qua, bắt đầu rỗng", () => {
    const box = fakeBox();
    for (const bad of [Buffer.from("rác không giải mã được"), Buffer.alloc(0), box.encrypt("không phải json"), box.encrypt(JSON.stringify({ v: 99, items: [] })), box.encrypt(JSON.stringify({ v: 1, items: [{ id: "x", text: 5 }, null, { id: 1, text: "ok ok", ts: Number.NaN }] }))]) {
      const m = memFs(); m.files.set("clip.bin", bad);
      const ctl = createClipController({ now: clock().now, settings: () => settings({ persist: true }), box, fs: m.fs, file: "clip.bin" });
      ctl.start();
      expect(ctl.list()).toEqual([]);
      expect(ctl.ingest({ text: "mục mới" }).stored).toBe(true);
    }
  });
  it("lọc mục hợp lệ trong file lẫn mục hỏng", () => {
    const box = fakeBox(), m = memFs(), c = clock();
    const p = createClipPersist({ file: "clip.bin", box, fs: m.fs });
    p.save([{ id: 1, text: "tốt tốt", ts: c.now(), pinned: true }, { id: 2, text: "", ts: c.now(), pinned: false }, { id: 1, text: "trùng id", ts: c.now(), pinned: false }]);
    expect(p.load().map((i) => i.text)).toEqual(["tốt tốt"]);
  });
  it("bật persist giữa chừng → ghi ngay lịch sử hiện có; tắt persist → xóa file", () => {
    const { ctl, set, m } = setup();
    ctl.ingest({ text: "a b" });
    set({ persist: true });
    expect(m.files.has("clip.bin")).toBe(true);
    set({ persist: false });
    expect(m.files.has("clip.bin")).toBe(false);
    expect(ctl.list().length).toBe(1); // RAM còn nguyên
  });
  it("tắt hẳn clipboard → xóa cả file; xóa hết → xóa file", () => {
    const { ctl, set, tm, m } = setup({ persist: true });
    ctl.ingest({ text: "a b" }); tm.run();
    expect(m.files.has("clip.bin")).toBe(true);
    ctl.clear();
    expect(m.files.has("clip.bin")).toBe(false);
    ctl.ingest({ text: "c d" }); tm.run();
    expect(m.files.has("clip.bin")).toBe(true);
    set({ enabled: false });
    expect(m.files.has("clip.bin")).toBe(false);
  });
  it("stop() ghi nốt (không mất mục chờ ghi) và giữ file", () => {
    const { ctl, m } = setup({ persist: true });
    ctl.ingest({ text: "a b" });
    ctl.stop();
    expect(m.files.has("clip.bin")).toBe(true);
  });
  it("lỗi ghi đĩa không làm hỏng RAM", () => {
    const { ctl, tm, m } = setup({ persist: true });
    m.fs.writeAtomic = () => { throw new Error("đĩa đầy"); };
    ctl.ingest({ text: "a b" });
    expect(() => tm.run()).not.toThrow();
    expect(ctl.list().length).toBe(1);
  });
  it("mục hết hạn không bị nạp lại từ file", () => {
    const { ctl, tm, c, box, m } = setup({ persist: true, ttlMinutes: 5 });
    ctl.ingest({ text: "a b" }); tm.run(); ctl.stop();
    c.tick(6 * 60_000);
    const again = createClipController({ now: c.now, settings: () => settings({ persist: true, ttlMinutes: 5 }), box, fs: m.fs, file: "clip.bin" });
    again.start();
    expect(again.list()).toEqual([]);
  });
});
