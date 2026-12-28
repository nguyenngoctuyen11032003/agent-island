import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Logo Codex (hình của ChatGPT) lấy từ tiện ích "openai.chatgpt" đã cài trên máy, không đóng gói logo vào app.
 * `roots` = các thư mục tiện ích (VS Code, Insiders, Cursor); thư mục đầu có ảnh thắng, trong đó lấy bản mới nhất.
 */
export function codexLogoFile(roots: readonly string[]): string | undefined {
  for (const root of roots) {
    let names: string[];
    try { names = readdirSync(root); } catch { continue; }
    const hit = names.filter((n) => n.toLowerCase().startsWith("openai.chatgpt-"))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
      .map((n) => join(root, n, "resources", "blossom.dark.png"))
      .find((p) => existsSync(p));
    if (hit) return hit;
  }
  return undefined;
}
