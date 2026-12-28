import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { agentPlaceOfRoutes, builtinIconKey, builtinOfKey } from "../../src/core/app-identity";
import { codexLogoFile } from "../../src/main/codex-logo";

const root = mkdtempSync(join(tmpdir(), "codex-logo-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const ext = (dir: string, name: string, withLogo = true) => {
  const res = join(root, dir, name, "resources");
  mkdirSync(res, { recursive: true });
  if (withLogo) writeFileSync(join(res, "blossom.dark.png"), "x");
  return join(res, "blossom.dark.png");
};

describe("logo Codex lấy từ tiện ích ChatGPT đã cài", () => {
  it("chọn bản mới nhất theo số, bỏ bản không có ảnh và tiện ích khác", () => {
    ext("a", "openai.chatgpt-26.999.1-win32-x64");
    const newest = ext("a", "openai.chatgpt-26.1218.51550-win32-x64");
    ext("a", "openai.chatgpt-27.0.0-win32-x64", false);
    ext("a", "other.ext-99.0.0");
    expect(codexLogoFile([join(root, "khong-co"), join(root, "a")])).toBe(newest);
  });

  it("chưa cài thì không có", () => {
    expect(codexLogoFile([join(root, "khong-co")])).toBeUndefined();
  });

  it("mục hộp thư của Codex dùng icon Codex", () => {
    expect(agentPlaceOfRoutes("agent|codex")).toBe("codex");
    expect(builtinOfKey(builtinIconKey("codex"))).toBe("codex");
  });
});
