import { describe, expect, it } from "vitest";
import { read } from "./helpers";

const text = read(".github/dependabot.yml");
const blocks = text.split(/^  - package-ecosystem:/m).slice(1);

describe("dependabot.yml", () => {
  it("version 2 và hai hệ sinh thái npm + github-actions", () => {
    expect(text).toMatch(/^version:\s*2\s*$/m);
    expect(blocks.map((b) => b.split("\n")[0]!.trim()).sort()).toEqual(["github-actions", "npm"]);
  });
  it("mỗi hệ có thư mục gốc, lịch hằng tuần, giới hạn PR, nhãn và nhóm", () => {
    for (const b of blocks) {
      expect(b).toMatch(/directory:\s*"\/"/);
      expect(b).toMatch(/interval:\s*weekly/);
      expect(b).toMatch(/open-pull-requests-limit:\s*[1-9]\d*/);
      expect(b).toMatch(/labels:\s*\[.*"dependencies".*\]/);
      expect(b).toMatch(/groups:\s*\n/);
    }
  });
  it("Electron có nhóm riêng, không gom lẫn vào bản vá dev chung", () => {
    const npm = blocks.find((b) => b.startsWith(" npm"))!;
    expect(npm).toMatch(/electron-toolchain:\s*\n\s+patterns:\s*\["electron", "electron-builder"\]/);
    expect(npm).toMatch(/exclude-patterns:\s*\["electron", "electron-builder"\]/);
  });
  it("không có khóa ngoài lược đồ ở cấp cao nhất", () => {
    const top = [...text.matchAll(/^([a-z-]+):/gm)].map((m) => m[1]);
    expect(top.sort()).toEqual(["updates", "version"]);
  });
  it("không có thông tin đăng nhập registry riêng", () => {
    expect(text).not.toMatch(/registries:|password|token/i);
  });
});
