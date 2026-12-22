import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_DEFAULTS, type ProviderProbe } from "../../src/core/agent-mode";
import { PermissionBroker } from "../../src/main/permissions";
import { findBinary } from "../../src/main/providers/binary";
import { spawnAgentProc } from "../../src/main/providers/agent/process";
import { AgentService } from "../../src/main/providers/agent/service";
import { noCu } from "./helpers";

/**
 * Chạy THẬT Claude Code/Codex đã đăng nhập trên máy qua đúng đường "trợ lý chat → work" (tốn token của gói người dùng).
 * Chỉ chạy khi đặt AGENT_ISLAND_LIVE_WORK=claude|codex. Ví dụ: AGENT_ISLAND_LIVE_WORK=claude npx vitest run tests/agent-mode/chat-work.live.test.ts
 */
const which = process.env.AGENT_ISLAND_LIVE_WORK as "claude" | "codex" | undefined;

describe.skipIf(!which)("việc giao từ chat — chạy thật", () => {
  it("tạo tệp trong thư mục làm việc, kiểm chứng, báo cáo về đúng cuộc trò chuyện", async () => {
    const provider = which!;
    const cwd = mkdtempSync(join(tmpdir(), "ai-chat-work-"));
    const results: Array<{ convId: string; ok: boolean; text: string }> = [];
    let finished!: () => void;
    const end = new Promise<void>((r) => { finished = r; });
    const svc = new AgentService({
      settings: () => ({ ...AGENT_DEFAULTS, enabled: false, effort: "low" }),
      lang: () => "vi", now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
      binary: (p) => findBinary(p, ""),
      probes: async () => ({ [provider]: { installed: true, loggedIn: true } as ProviderProbe }),
      spawn: (o) => spawnAgentProc(o),
      broker: new PermissionBroker({}),
      cu: noCu(), thumb: () => null, emit: () => undefined, existsDir: (p) => existsSync(p), log: (m) => console.log(m),
      chatResult: (r) => { results.push(r); finished(); },
    });
    try {
      const r = await svc.start({ task: "Tạo tệp loi-chao.txt trong thư mục hiện tại với đúng một dòng: xin chao tu agent island. Đọc lại tệp để kiểm chứng.", cwd, chat: true, level: "full", provider, convId: "live-1" });
      expect(r.ok).toBe(true);
      await Promise.race([end, new Promise((_, rej) => setTimeout(() => rej(new Error("quá giờ")), 240_000))]);
      console.log("Báo cáo:", results[0]?.text);
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ convId: "live-1", ok: true });
      expect(readFileSync(join(cwd, "loi-chao.txt"), "utf8").trim().toLowerCase().replace(/\.$/, "")).toBe("xin chao tu agent island");
    } finally {
      svc.stop("user");
      try { rmSync(cwd, { recursive: true, force: true }); } catch { /* tiến trình còn giữ tệp */ }
    }
  }, 300_000);
});
