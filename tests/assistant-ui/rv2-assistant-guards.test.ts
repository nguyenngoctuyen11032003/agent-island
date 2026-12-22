import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isBlockedOpenPath } from "../../src/core/actions";
import { ChatStore } from "../../src/main/chat-store";
import { CALENDAR_HINT } from "../../src/main/modules/assistant";
import { parseCodexCache } from "../../src/main/providers/models";

describe("rv2: CALENDAR_HINT không kèm lịch cho câu không liên quan", () => {
  it("'lịch sử', 'lịch sự', 'prevent', 'eventually' không phải câu về lịch", () => {
    for (const q of ["Cho tôi biết lịch sử Việt Nam", "Anh ấy rất lịch sự", "How do I prevent this bug?", "It will eventually work"]) expect(CALENDAR_HINT.test(q), q).toBe(false);
  });
  it("câu về lịch vẫn khớp", () => {
    for (const q of ["Xem lịch giúp tôi", "lịch họp chiều nay", "Any events today?", "Is there an event tomorrow", "sự kiện tuần này"]) expect(CALENDAR_HINT.test(q), q).toBe(true);
  });
});

describe("rv2: isBlockedOpenPath chặn thêm kịch bản/gói cài chạy được bằng cú mở tệp", () => {
  it("Python, MSIX/APPX, ClickOnce, JNLP, XLL…", () => {
    for (const f of ["a.py", "a.PYW", "a.pyz", "a.msix", "a.appx", "a.msixbundle", "a.appinstaller", "a.application", "a.jnlp", "a.xll", "a.wsc", "a.ps1xml", "a.psc1", "a.scf", "a.diagcab", "a.settingcontent-ms", "a.py."]) {
      expect(isBlockedOpenPath("C:\\x\\" + f), f).toBe(true);
    }
  });
  it("tệp thường vẫn mở được", () => {
    for (const f of ["bao-cao.pdf", "anh.png", "ghi-chu.txt", "python.md", "py", "bang.xlsx"]) expect(isBlockedOpenPath("C:\\x\\" + f), f).toBe(false);
  });
});

describe("rv2: parseCodexCache — priority 0 là ưu tiên cao nhất", () => {
  it("model priority 0 đứng đầu, không bị đẩy xuống cuối", () => {
    const r = parseCodexCache({ models: [
      { slug: "b", visibility: "list", priority: 2 },
      { slug: "zero", visibility: "list", priority: 0 },
      { slug: "none", visibility: "list" },
      { slug: "a", visibility: "list", priority: 1 },
    ] });
    expect(r.map((m) => m.id)).toEqual(["zero", "a", "b", "none"]);
  });
});

describe("rv2: ChatStore chịu được dữ liệu hỏng trong tệp", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "chat-rv2-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  it("tin null / thiếu nội dung / sai kiểu bị bỏ, list() và get() không ném lỗi", () => {
    const file = join(dir, "c.json");
    writeFileSync(file, JSON.stringify([
      { id: "ok", title: "T", createdAt: 1, updatedAt: 5, messages: [null, 7, { id: "m0", role: "user" }, { id: "m1", role: "assistant", content: 123 }, { id: "m2", role: "user", content: "xin chào", ts: 1 }] },
      { id: "bad", title: 5, createdAt: "x", updatedAt: "y", messages: [{ id: "z", role: "robot", content: "?" }] },
    ]));
    const s = new ChatStore(file, 0);
    expect(() => s.list()).not.toThrow();
    expect(s.get("ok")!.messages.map((m) => m.id)).toEqual(["m2"]);
    const bad = s.list().find((c) => c.id === "bad");
    expect(bad?.count).toBe(0);
    expect(typeof s.get("bad")!.title).toBe("string");
    expect(Number.isFinite(s.get("bad")!.updatedAt)).toBe(true);
    expect(s.append("ok", { role: "user", content: "tiếp" })).not.toBeNull();
  });
});
