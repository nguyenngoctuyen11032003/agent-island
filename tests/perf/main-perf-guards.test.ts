import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MEDIA_SCRIPT } from "../../src/main/modules/media";

describe("perf(main): bảo vệ các tối ưu tiến trình chính", () => {
  it("media.ps1 giãn nhịp khi không có gì phát, nhưng vẫn nhận lệnh ngay", () => {
    expect(MEDIA_SCRIPT).toContain("$quiet=0");
    expect(MEDIA_SCRIPT).toMatch(/if\(\$quiet -gt 20\)\{ \$nap=30 \}/);
    // vòng ngủ vẫn dừng ngay khi hàng đợi lệnh có việc
    expect(MEDIA_SCRIPT).toMatch(/\[In\]::Q\.IsEmpty/);
    // tiết kiệm pin không nhanh hơn nhịp thường
    expect(MEDIA_SCRIPT).toMatch(/if\(\$eco -and \$nap -lt 40\)\{ \$nap=40 \}/);
  });

  it("gói cài chỉ mang locale vi và en-US, không mang sourcemap", () => {
    const y = readFileSync("electron-builder.yml", "utf8");
    expect(y).toMatch(/electronLanguages:\s*\n\s*- (vi|en-US)\s*\n\s*- (vi|en-US)\s*\n(?!\s*- )/); // đúng hai locale: vi và en-US (thứ tự tùy)
    expect(y).toMatch(/- vi\b/); expect(y).toMatch(/- en-US/);
    expect(y).toContain('"!**/*.map"');
  });

  it("pushState có trần chờ để bão sự kiện không làm đói snapshot", () => {
    const s = readFileSync("src/main/app/snapshot.ts", "utf8");
    expect(s).toMatch(/MAX_PUSH_WAIT_MS\s*=\s*200/);
    expect(s).toContain("pendingSince = 0");
  });
});
