// chat-store + store (phiên agent) dùng safe-fs: khôi phục từ .bak khi file hỏng, ghi nguyên tử.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatStore } from "../../../src/main/chat-store";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { SessionStore } from "../../../src/main/store";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-cs-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });

describe("ChatStore + safe-fs", () => {
  it("mỗi lần flush ghi nguyên tử (không .tmp); lần 2 tạo .bak; cắt cụt ở nhiều vị trí → nạp lại bản trước, không mất cả kho", () => {
    const file = join(dir, "c.json");
    const s = new ChatStore(file, 0);
    const a = s.create(1000); s.append(a.id, { role: "user", content: "tin của A" }); s.flush();
    const b = s.create(2000); s.append(b.id, { role: "user", content: "tin của B" }); s.flush();
    expect(existsSync(`${file}.tmp`)).toBe(false);
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    expect(JSON.parse(bak.toString("utf8"))).toHaveLength(1);
    for (let k = 0; k < full.length; k += Math.max(1, Math.floor(full.length / 40))) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const r = new ChatStore(file);
      expect(r.list().map((x) => x.id), `cắt ${k}`).toEqual([a.id]);
      expect(recentRecoveries()[0]).toMatchObject({ label: "chat", kind: "restored" });
    }
  });
  it("file hỏng và không có .bak: bắt đầu trống, không ném, báo 'lost'", () => {
    const file = join(dir, "c.json"); writeFileSync(file, "{hỏng");
    expect(new ChatStore(file).list()).toEqual([]);
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
    expect(readFileSync(`${file}.corrupt`, "utf8")).toBe("{hỏng");
  });
  it("gốc không phải mảng bị coi là hỏng (không nạp rác)", () => {
    const file = join(dir, "c.json"); writeFileSync(file, '{"a":1}');
    expect(new ChatStore(file).list()).toEqual([]);
  });
});

describe("SessionStore + safe-fs", () => {
  it("flush ghi nguyên tử; hỏng → khôi phục từ .bak", () => {
    const file = join(dir, "sessions.json");
    const s = new SessionStore(file);
    s.apply({ sessionId: "real-1", type: "session_start", ts: Date.now(), source: "cli" }); s.flush();
    s.apply({ sessionId: "real-2", type: "session_start", ts: Date.now(), source: "cli" }); s.flush();
    expect(existsSync(`${file}.tmp`)).toBe(false);
    writeFileSync(file, readFileSync(file).subarray(0, 30));
    const r = new SessionStore(file); r.load();
    expect(r.all().map((x) => x.id)).toEqual(["real-1"]);
    expect(recentRecoveries()[0]).toMatchObject({ label: "sessions", kind: "restored" });
  });
  it("chưa có file: trống, không báo sự cố", () => {
    const r = new SessionStore(join(dir, "none.json")); r.load();
    expect(r.all()).toEqual([]); expect(recentRecoveries()).toEqual([]);
  });
});
