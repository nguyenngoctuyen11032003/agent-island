import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(p, "utf8");

describe("khôi phục: nối ở main/index.ts và các module (qa-recover mục 6)", () => {
  const idx = src("src/main/index.ts");

  it("onFatalFlush cho phiên agent, chat và luật quyền (hộp thư SQLite không cần)", () => {
    expect(idx).toMatch(/import \{ attachRendererRecovery, onFatalFlush \} from "\.\/crash-recovery"/);
    expect(idx).toMatch(/onFatalFlush\(\(\) => store\.flush\(\)\)/);
    expect(idx).toMatch(/onFatalFlush\(\(\) => chatStore\.flush\(\)\)/);
    expect(idx).toMatch(/onFatalFlush\(\(\) => hub\.perm\?\.rules\.flush\(\)\)/);
  });

  it("island: bỏ cuộc tạm thời thì báo người dùng (onGiveUp)", () => {
    expect(idx).toMatch(/attachRendererRecovery\(ctx\.island\.webContents, \{[\s\S]*onGiveUp: \(\) => \{[\s\S]*giveUpNoticeText\(/);
  });

  it("thông báo Windows dùng giám sát chung và gọi resync sau khi chạy lại", () => {
    const n = src("src/main/modules/notifications.ts");
    expect(n).toContain("createHelperSupervisor");
    expect(n).toMatch(/if \(recovered\) \{ recovered = false; notifResync\(\); \}/);
    expect(n).not.toMatch(/proc\.on\("exit", \(code\) => \{\s*if \(run !== r \|\| r\.proc !== proc\) return;\s*r\.proc = undefined; r\.access = "error"/);
  });

  it("kho nhỏ ghi nguyên tử: assistant/schedule không còn writeFileSync thẳng", () => {
    for (const f of ["src/main/modules/assistant.ts", "src/main/modules/schedule.ts"]) expect(src(f), f).not.toMatch(/writeFileSync\(/);
    expect(src("src/main/modules/small-stores.ts")).toMatch(/mode: 0o600, backup: false/);
    expect(src("src/main/permrules/rule-store.ts")).toContain("readJsonVia");
  });
});
