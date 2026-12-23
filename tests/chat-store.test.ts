import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toPast } from "../src/main/chat-controller";
import { ChatStore, MAX_CONVERSATIONS, MAX_MESSAGES, migrate, titleFrom } from "../src/main/chat-store";

let dir = ""; let file = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "chat-")); file = join(dir, "c.json"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ChatStore", () => {
  it("tạo, thêm tin, đặt tên theo câu hỏi đầu tiên, liệt kê mới nhất trước", () => {
    const s = new ChatStore();
    const a = s.create(1000), b = s.create(2000);
    s.append(a.id, { role: "user", content: "  Hôm nay   có   lịch gì không?  ", ts: 3000 });
    expect(s.get(a.id)!.title).toBe("Hôm nay có lịch gì không?");
    s.append(a.id, { role: "user", content: "câu hai" });
    expect(s.get(a.id)!.title).toBe("Hôm nay có lịch gì không?");
    expect(s.list().map((x) => x.id)).toEqual([a.id, b.id]);
    expect(s.list()[0]!.count).toBe(2);
  });
  it("lưu nguyên tử và nạp lại; file hỏng thì bắt đầu trống", () => {
    const s = new ChatStore(file, 0);
    const c = s.create();
    s.append(c.id, { role: "user", content: "xin chào" });
    s.flush();
    expect(new ChatStore(file).get(c.id)!.messages[0]!.content).toBe("xin chào");
    writeFileSync(file, "{hỏng");
    expect(new ChatStore(file).list()).toEqual([]);
    expect(() => readFileSync(file + ".tmp")).toThrow();
  });
  it("giới hạn số cuộc trò chuyện và số tin mỗi cuộc; cắt nội dung quá dài", () => {
    const s = new ChatStore();
    for (let i = 0; i < MAX_CONVERSATIONS + 5; i++) s.create(i);
    expect(s.list()).toHaveLength(MAX_CONVERSATIONS);
    const c = s.create();
    for (let i = 0; i < MAX_MESSAGES + 20; i++) s.append(c.id, { role: "user", content: "x" });
    expect(s.get(c.id)!.messages).toHaveLength(MAX_MESSAGES);
    const m = s.append(c.id, { role: "assistant", content: "y".repeat(100_000) })!;
    expect(m.content.length).toBe(24_000);
  });
  it("trạng thái thẻ hành động, đổi tên, xóa; id lạ thì từ chối", () => {
    const s = new ChatStore();
    const c = s.create();
    const m = s.append(c.id, { role: "assistant", content: "ok", actions: [{ action: { type: "note", text: "n" }, state: "pending" }] })!;
    expect(s.setActionState(c.id, m.id, 0, "done", "Đã lưu")).toBe(true);
    expect(s.get(c.id)!.messages[0]!.actions![0]).toMatchObject({ state: "done", note: "Đã lưu" });
    expect(s.setActionState(c.id, m.id, 5, "done")).toBe(false);
    expect(s.setActionState("nope", m.id, 0, "done")).toBe(false);
    expect(s.rename(c.id, "  Tên mới  ")).toBe(true);
    expect(s.rename(c.id, "   ")).toBe(false);
    expect(s.remove(c.id)).toBe(true);
    expect(s.remove(c.id)).toBe(false);
    expect(s.append("nope", { role: "user", content: "x" })).toBeNull();
  });
  it("titleFrom", () => { expect(titleFrom("")).toBe("Cuộc trò chuyện mới"); expect(titleFrom("a".repeat(100))).toHaveLength(48); });
});

describe("tệp trò chuyện bị sửa/hỏng một phần", () => {
  it("thẻ hành động sai dạng, tin thiếu mã ⇒ vẫn mở được và nhắn tiếp được cuộc đó", () => {
    const c = migrate({ id: "c", title: "t", createdAt: 1, updatedAt: 1, messages: [
      { role: "user", content: "hẹn giờ" },
      { id: "a", role: "assistant", content: "", ts: 2, actions: "hỏng" },
      { id: "b", role: "assistant", content: "", ts: 3, actions: [null, { state: "done" }, { action: { type: "timer", minutes: 5, label: "5′" }, state: "done" }] },
      { id: "b", role: "assistant", content: "trùng mã", ts: "x" },
    ] } as never);
    expect(() => toPast(c.messages)).not.toThrow();
    expect(toPast(c.messages).map((m) => m.content)).toEqual(["hẹn giờ", expect.stringContaining("5"), "trùng mã"]);
    expect(new Set(c.messages.map((m) => m.id)).size).toBe(4);
    expect(c.messages.every((m) => typeof m.id === "string" && Number.isFinite(m.ts))).toBe(true);
  });
});
