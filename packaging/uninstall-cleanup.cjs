// Dọn dẹp khi gỡ cài đặt (Agent G). Trình gỡ NSIS (packaging/installer.nsh) chạy:
//   set ELECTRON_RUN_AS_NODE=1 && "Agent Island.exe" "<resources>\uninstall-cleanup.cjs" --hooks
// Chỉ gỡ ĐÚNG các mục hook của Agent Island trong ~/.claude/settings.json và ~/.codex/hooks.json
// (giữ mục của người dùng, có bản sao lưu) bằng chính mã của app trong app.asar.
// Dữ liệu ~/.agent-island do trình gỡ tự xóa nếu người dùng chọn (mặc định giữ).
"use strict";
const path = require("path");

function main(argv) {
  const i = argv.indexOf("--resources");
  const resources = i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : __dirname;
  const dist = path.join(resources, "app.asar", "dist", "main");
  const out = [];
  if (argv.includes("--hooks")) {
    const { uninstall } = require(path.join(dist, "cli", "hooks-config.js"));
    const { CLAUDE_SETTINGS, CODEX_HOOKS } = require(path.join(dist, "main", "paths.js"));
    // Codex: dùng bộ gỡ riêng của Codex (Agent C) nếu có; bản cũ không có thì dùng bộ gỡ chung (cùng dấu "agent-island").
    let codexUninstall = (file) => uninstall(file);
    try {
      const cx = require(path.join(dist, "cli", "codex-hooks-config.js"));
      if (typeof cx.uninstallCodexHooks === "function") codexUninstall = (file) => cx.uninstallCodexHooks(file);
    } catch { /* bản cài cũ */ }
    for (const [file, fn] of [[CLAUDE_SETTINGS, uninstall], [CODEX_HOOKS, codexUninstall]]) {
      try {
        const r = fn(file);
        out.push(`${r.changed ? "đã gỡ" : "không có"} hook: ${file}${r.backup ? ` (sao lưu ${r.backup})` : ""}`);
      } catch (e) {
        out.push(`LỖI ${file}: ${e && e.message}`);
      }
    }
  }
  return out;
}

if (require.main === module) {
  for (const line of main(process.argv.slice(2))) console.log(line);
}
module.exports = { main };
