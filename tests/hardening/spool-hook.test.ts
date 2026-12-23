import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drainSpool, SPOOL_MAX_BYTES } from "../../src/main/spool";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-spool-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const line = (ts: number, sid = "s") => JSON.stringify({ v: 1, ts, payload: { hook_event_name: "Stop", session_id: sid } });

describe("spool: đọc bù", () => {
  it("dòng hỏng, null, số, mảng bị bỏ; chỉ trả phong bì là object", () => {
    const f = join(dir, "spool.ndjson");
    writeFileSync(f, [line(2), "null", "5", "[]", "{hỏng", line(1), ""].join("\n"));
    const out = drainSpool(f);
    expect(out.map((e) => e.ts)).toEqual([1, 2]);
    expect(existsSync(f)).toBe(false);
  });

  it("file .reading còn sót từ lần trước (app sập giữa chừng) không bị ghi đè mất", () => {
    const f = join(dir, "spool.ndjson");
    writeFileSync(f + ".reading", line(1, "cũ") + "\n");
    writeFileSync(f, line(2, "mới") + "\n");
    const out = drainSpool(f);
    expect(out.map((e) => e.payload.session_id)).toEqual(["cũ", "mới"]);
    expect(existsSync(f + ".reading")).toBe(false);
  });

  it("gộp cả bản xoay vòng .old do hook tạo", () => {
    const f = join(dir, "spool.ndjson");
    writeFileSync(join(dir, "spool.old.ndjson"), line(1, "old") + "\n");
    writeFileSync(f, line(2, "cur") + "\n");
    expect(drainSpool(f).map((e) => e.payload.session_id)).toEqual(["old", "cur"]);
    expect(existsSync(join(dir, "spool.old.ndjson"))).toBe(false);
  });

  it("ts thiếu/hỏng không làm hỏng thứ tự (xếp cuối, giữ thứ tự ghi)", () => {
    const f = join(dir, "spool.ndjson");
    writeFileSync(f, [JSON.stringify({ v: 1, payload: { a: 1 } }), line(3), JSON.stringify({ v: 1, ts: "x", payload: { a: 2 } }), line(1)].join("\n"));
    const out = drainSpool(f);
    expect(out.map((e) => e.ts)).toEqual([1, 3, undefined, "x"]);
  });

  it("spool phình quá trần: chỉ đọc phần cuối (sự kiện mới nhất), không nạp cả file", () => {
    const f = join(dir, "spool.ndjson");
    const one = line(0) + "\n";
    const n = Math.ceil((SPOOL_MAX_BYTES * 1.5) / one.length);
    writeFileSync(f, Array.from({ length: n }, (_, i) => line(i)).join("\n") + "\n");
    const out = drainSpool(f);
    expect(out.length).toBeLessThan(n);
    expect(out.length).toBeGreaterThan(0);
    expect(out[out.length - 1]!.ts).toBe(n - 1);
  });
});

describe("hook.js khi app tắt", () => {
  const hook = resolve(__dirname, "../../hook/hook.js");
  const run = (home: string, payload: object) => {
    const t = Date.now();
    execFileSync(process.execPath, [hook], { input: JSON.stringify(payload), env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "" }, timeout: 10_000 });
    return Date.now() - t;
  };
  const setup = () => {
    const home = mkdtempSync(join(dir, "home-"));
    mkdirSync(join(home, ".agent-island"));
    // Cổng không có ai nghe: mô phỏng app đã tắt.
    writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify({ port: 1 }));
    return home;
  };

  it("ghi spool, thoát 0", () => {
    const home = setup();
    run(home, { hook_event_name: "Stop", session_id: "x" });
    const spool = readFileSync(join(home, ".agent-island", "spool.ndjson"), "utf8").trim().split("\n");
    expect(spool).toHaveLength(1);
    expect(JSON.parse(spool[0]!).payload.session_id).toBe("x");
  });

  it("spool vượt trần thì xoay vòng sang .old (không phình vô hạn)", () => {
    const home = setup();
    const f = join(home, ".agent-island", "spool.ndjson");
    writeFileSync(f, "x".repeat(SPOOL_MAX_BYTES + 10));
    run(home, { hook_event_name: "Stop", session_id: "y" });
    expect(statSync(join(home, ".agent-island", "spool.old.ndjson")).size).toBe(SPOOL_MAX_BYTES + 10);
    expect(readFileSync(f, "utf8").trim().split("\n")).toHaveLength(1);
  });
});
