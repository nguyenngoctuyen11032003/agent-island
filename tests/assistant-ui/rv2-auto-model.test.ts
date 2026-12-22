import { describe, expect, it } from "vitest";
import { classify } from "../../src/renderer/assistant/auto-model";

describe("rv2: classify — từ khóa lập trình trong câu thường không phải code", () => {
  it("tiếng Anh thường dùng let/return/class/select/import/function", () => {
    for (const q of ["Let me know what time it is", "Please select a color for my room", "I want to import goods from China", "What is the function of the liver?", "Which class starts at nine?", "Can I return this jacket?"]) {
      expect(classify(q), q).toBe("short");
    }
  });
  it("code thật vẫn là code", () => {
    for (const q of ["const a = 1", "let x = 5", "function foo() { return 1 }", "class Foo extends Bar {", "import os", "import { a } from 'b'", "select name from users", "insert into t values (1)", "def f(x): return x", "```py\nx\n```"]) {
      expect(classify(q), q).toBe("code");
    }
  });
});
