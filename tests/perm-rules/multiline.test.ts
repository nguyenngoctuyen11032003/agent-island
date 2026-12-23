// Lệnh nhiều dòng: xuống dòng là DẤU TÁCH LỆNH của shell. Gộp xuống dòng thành khoảng trắng trước khi xét làm dòng thứ hai lọt qua tự duyệt.
import { describe, expect, it } from "vitest";
import type { PermRule } from "../../src/core/agent-types";
import { evaluate, matchRule, requestTarget, ruleFromRequest, type RuleRequest } from "../../src/core/perm-rules";

const NOW = 1_800_000_000_000;
const CWD = "C:\\proj\\app";
const req = (command: string, tool = "Bash"): RuleRequest => ({ tool, input: { command }, cwd: CWD, agent: "claude", sessionId: "s1" });
const rule = (command: string, scope: "command" | "tool-project" = "command"): PermRule => {
  const r = ruleFromRequest(req(command), { scope, expiry: "1h" }, { now: NOW, count: 0, newId: () => "r1" });
  if (!r.ok) throw new Error(r.error);
  return r.rule;
};
const decide = (command: string, rules: PermRule[] = [], safe = true, tool = "Bash") => evaluate({ req: req(command, tool), rules, now: NOW, safeList: { enabled: safe, commands: [] } }).action;

describe("tự duyệt với lệnh nhiều dòng", () => {
  it.each(["git status\nnode gui-du-lieu.js", "ls\n./deploy.sh", "git status\r\nnode a.js", "ls\r./deploy.sh", "git status \n\n  node a.js"])("danh sách an toàn: dòng sau không an toàn thì phải hỏi (%j)", (c) => {
    expect(decide(c)).toBe("ask");
    expect(decide(c, [], true, "PowerShell")).toBe("ask");
  });

  it("danh sách an toàn: mọi dòng đều an toàn thì vẫn tự duyệt như cũ", () => {
    expect(decide("git status\ngit diff")).toBe("allow");
    expect(decide("git status\r\ngit diff\n")).toBe("allow");
    expect(decide("  git   status  ")).toBe("allow");
  });

  it("quy tắc tiền tố: dòng thứ hai không được đi nhờ dòng đầu", () => {
    const r = rule("npm test");
    expect(r.scope.match).toBe("prefix");
    expect(decide("npm test -- -t x", [r], false)).toBe("allow");
    for (const c of ["npm test\nnode gui-du-lieu.js", "npm test\r\nmake deploy", "npm test\n\nmake deploy"]) {
      expect(matchRule(r, req(c), NOW), c).toBe(false);
      expect(decide(c, [r], false), c).toBe("ask");
    }
  });

  it("quy tắc tạo từ lệnh nhiều dòng: chỉ khớp đúng lệnh đó, không khớp bản viết một dòng", () => {
    const r = rule("npm test\nnpm run lint");
    expect(r.scope.match).toBe("exact");
    expect(matchRule(r, req("npm test\r\nnpm run lint\r\n"), NOW)).toBe(true);
    expect(matchRule(r, req("npm test npm run lint"), NOW)).toBe(false);
    expect(matchRule(r, req("npm test\nnpm run lint\nnode x.js"), NOW)).toBe(false);
  });

  it("quy tắc rộng: đầu lệnh nhạy cảm nằm ở dòng sau vẫn bị chặn", () => {
    const r = rule("make build", "tool-project");
    expect(decide("make build", [r], false)).toBe("allow");
    expect(decide("make build\nnode gui-du-lieu.js", [r], false)).toBe("ask");
  });

  it("đích của công cụ không phải shell không đổi", () => {
    expect(requestTarget("WebSearch", { query: "a\n b" })).toBe("a b");
    expect(requestTarget("Bash", { command: " a \n  b\t c " })).toBe("a\nb c");
  });
});
