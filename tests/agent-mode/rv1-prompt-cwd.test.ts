import { describe, expect, it } from "vitest";
import { agentSystemPrompt } from "../../src/core/agent-mode-args";

describe("rv1: lời nhắc hệ thống giữ NGUYÊN đường dẫn làm việc, kể cả có ký tự '$'", () => {
  for (const cwd of ["D:\\dự án\\$&x", "C:\\a$'b", "C:\\a$`b", "C:\\a$$b", "\\\\máy\\chia$\\v$1"]) {
    it(JSON.stringify(cwd), () => {
      for (const lang of ["vi", "en"] as const) {
        const p = agentSystemPrompt({ lang, cwd, cu: false, level: "ask", provider: "claude" });
        expect(p).toContain(`${cwd}.`);
        expect(p).not.toContain("{cwd}");
      }
    });
  }
});
