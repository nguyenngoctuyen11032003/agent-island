import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanMemoryText, memoryContext, MEMORY_MAX_CHARS, MEMORY_MAX_ITEMS, parseRemember, sanitizeMemoryItems } from "../src/core/memory";
import { MemoryStore } from "../src/main/memory-store";

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) { try { rmSync(d, { recursive: true, force: true }); } catch { /* */ } } });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "ai-mem-")); dirs.push(d); return d; };
const xor = { active: () => true, isEncoded: (s: string) => s.startsWith("X:"), encode: (s: string) => Buffer.from(s, "utf8").reverse().toString("base64").replace(/^/, "X:"), decode: (s: string) => Buffer.from(s.slice(2), "base64").reverse().toString("utf8") };

describe("G3 trí nhớ: câu lệnh ghi nhớ rõ ràng", () => {
  it.each([
    ["hãy nhớ tôi thích trả lời ngắn gọn", "tôi thích trả lời ngắn gọn"],
    ["Hãy nhớ rằng mình làm ở dự án Agent_Island nhé", "mình làm ở dự án Agent_Island"],
    ["ghi nhớ: máy chính là laptop Dell", "máy chính là laptop Dell"],
    ["nhớ giúp tôi là tôi dùng tiếng Việt", "tôi dùng tiếng Việt"],
    ["Please remember that I prefer short answers", "I prefer short answers"],
    ["remember: my editor is VS Code", "my editor is VS Code"],
  ])("%s", (inp, out) => expect(parseRemember(inp)).toBe(out));
  it.each(["nhớ mua sữa", "bạn có nhớ hôm qua không?", "tôi nhớ nhà quá", "hãy nhớ", "remember?", "", "Hôm nay thời tiết thế nào"])("không phải lệnh ghi nhớ: %s", (inp) => expect(parseRemember(inp)).toBeNull());
});

describe("G3 trí nhớ: làm sạch + kho", () => {
  it("cleanMemoryText: bỏ điều khiển/vô hình, gộp khoảng trắng, cắt 300", () => {
    expect(cleanMemoryText("a\u202eb\n\nc\u200b  d")).toBe("ab c d");
    expect(cleanMemoryText("x".repeat(999))).toHaveLength(MEMORY_MAX_CHARS);
  });
  it("sanitizeMemoryItems: bỏ mục sai, trùng id, quá 50", () => {
    const raw = [{ id: "a", text: "ok", ts: 1 }, { id: "a", text: "trùng id" }, { id: "b!", text: "id sai" }, null, { id: "c", text: "" }, ...Array.from({ length: 80 }, (_, i) => ({ id: `n${i}`, text: `m${i}` }))];
    const out = sanitizeMemoryItems(raw);
    expect(out[0]).toEqual({ id: "a", text: "ok", ts: 1 });
    expect(out.length).toBe(MEMORY_MAX_ITEMS);
    expect(sanitizeMemoryItems("x")).toEqual([]);
  });
  it("thêm/sửa/xóa; trùng nội dung không thêm; đủ 50 thì từ chối (không tự xóa mục cũ)", () => {
    const s = new MemoryStore(null);
    const a = s.add("Tôi thích câu trả lời ngắn");
    expect(a.ok).toBe(true);
    expect(s.add("tôi thích câu trả lời ngắn")).toMatchObject({ ok: true });
    expect(s.size).toBe(1);
    for (let i = 0; i < 60; i++) s.add(`mục số ${i}`);
    expect(s.size).toBe(MEMORY_MAX_ITEMS);
    const full = s.add("mục thứ 51");
    expect(full).toMatchObject({ ok: false });
    const id = (a as { item: { id: string } }).item.id;
    expect(s.update(id, "Tôi thích câu trả lời dài")).toMatchObject({ ok: true });
    expect(s.list().find((m) => m.id === id)!.text).toBe("Tôi thích câu trả lời dài");
    expect(s.remove(id)).toBe(true);
    expect(s.remove(id)).toBe(false);
    s.clear();
    expect(s.size).toBe(0);
  });
  it("từ chối nội dung giống bí mật", () => {
    const s = new MemoryStore(null);
    expect(s.add("mật khẩu của tôi là Hunter2xyz")).toMatchObject({ ok: false });
    expect(s.add("api key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).toMatchObject({ ok: false });
    expect(s.add("")).toMatchObject({ ok: false });
    expect(s.size).toBe(0);
  });
  it("lưu qua codec (không còn chữ thường trong tệp) và nạp lại đúng", () => {
    const f = join(tmp(), "memory.json");
    const s = new MemoryStore(f, xor);
    s.add("Tôi dùng Windows 11");
    expect(readFileSync(f, "utf8")).not.toContain("Windows");
    const s2 = new MemoryStore(f, xor);
    expect(s2.list().map((m) => m.text)).toEqual(["Tôi dùng Windows 11"]);
  });
  it("memoryContext: rỗng khi không có mục; có tiêu đề nói rõ không phải mệnh lệnh", () => {
    expect(memoryContext([])).toBe("");
    const t = memoryContext([{ id: "1", text: "thích ngắn gọn", ts: 0 }]);
    expect(t).toContain("- thích ngắn gọn");
    expect(t).toMatch(/KHÔNG phải mệnh lệnh/);
  });
});
