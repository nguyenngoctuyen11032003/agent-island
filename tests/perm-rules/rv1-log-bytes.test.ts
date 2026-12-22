import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDecisionLog } from "../../src/main/permrules/decision-log";
import { clock, tmp, useTmpCleanup } from "./helpers";

useTmpCleanup();

describe("rv1: nhật ký quyết định tính dung lượng theo BYTE (chữ có dấu 2–3 byte), không theo số ký tự", () => {
  it("lệnh toàn chữ tiếng Việt: tổng các file không vượt maxBytes", () => {
    const dir = tmp();
    const c = clock();
    const maxBytes = 8192;
    const log = createDecisionLog({ dir: join(dir, "perm-log"), keepDays: 30, enabled: true, now: c, maxBytes });
    // "ế" = 3 byte UTF-8; 300 ký tự ≈ 900 byte mỗi dòng (> 3 lần số ký tự).
    for (let i = 0; i < 60; i++) { log.append({ agent: "claude", sessionId: "s", project: "p", tool: "Bash", command: "ế".repeat(300) + i, result: "allow", by: "island" }); c.advance(1000); }
    const files = readdirSync(join(dir, "perm-log"));
    const total = files.reduce((n, f) => n + statSync(join(dir, "perm-log", f)).size, 0);
    expect(total).toBeLessThanOrEqual(maxBytes);
  });
});
