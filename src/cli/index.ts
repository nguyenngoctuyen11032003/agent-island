#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { request } from "node:http";
import { CODEX_CLI_HELP, runCodexCli } from "./codex-cli";
import { install, SettingsError, uninstall } from "./hooks-config";
import { deployPsHook } from "./ps-hook";
import { CLAUDE_SETTINGS, DATA_DIR, TOKEN_FILE } from "../main/paths";
import { ensureToken, loadSettings } from "../main/settings";
import type { HookEnvelope } from "../adapters/hooks";

/** Tìm hook/hook.js: trong dự án (dist/main/cli -> ../../../hook) hoặc trong resources khi đã đóng gói. */
export function hookPath(): string {
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [process.env.AGENT_ISLAND_HOOK, resolve(__dirname, "../../../hook/hook.js"), res && join(res, "hook", "hook.js")].filter(Boolean) as string[];
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error("Không tìm thấy hook/hook.js");
  return found;
}

function usage() {
  console.log(`agent-island <lệnh>

  install-hooks [--permissions]   thêm hook vào ~/.claude/settings.json (có sao lưu, không ghi đè hook sẵn có)
  uninstall-hooks                 gỡ đúng các mục của Agent Island
${CODEX_CLI_HELP}
  simulate [--session ID] [--project TÊN]   gửi chuỗi sự kiện giả tới app đang chạy
`);
}

async function simulate(args: string[]) {
  const arg = (n: string, d: string) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] ?? d : d;
  };
  const session = arg("--session", "sim-" + Math.random().toString(36).slice(2, 7));
  const project = arg("--project", "demo-project");
  const cwd = `C:\\work\\${project}`;
  const token = ensureToken();
  const port = loadSettings().port;
  let ts = Date.now();
  const send = (payload: Record<string, unknown>) =>
    new Promise<void>((done) => {
      // Không gửi claudePid: phiên giả không có tiến trình thật để kiểm tra.
      // Giờ thật lúc gửi (như hook.js), chỉ cộng 1 ms khi trùng để giữ thứ tự. Trước đây ts += 1 từ lúc bắt đầu nên
      // cả phiên ~11 s chỉ dài vài ms: tab Agent hiện thời lượng lượt "0s".
      const env: HookEnvelope = { v: 1, ts: (ts = Math.max(ts + 1, Date.now())), env: { entrypoint: "cli" }, payload: { session_id: session, cwd, ...payload } };
      const body = JSON.stringify(env);
      const r = request({ host: "127.0.0.1", port, path: "/event", method: "POST", headers: { "x-agent-island-token": token, "content-length": Buffer.byteLength(body) } }, (res) => {
        res.resume();
        res.on("end", done);
      });
      r.on("error", (e) => {
        console.error("Không gửi được (app đã chạy chưa?):", e.message);
        done();
      });
      r.end(body);
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  console.log(`Mô phỏng phiên ${session} (${project})`);
  await send({ hook_event_name: "SessionStart", source: "startup" });
  await wait(600);
  await send({ hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập trong auth.ts" });
  await wait(800);
  await send({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: `${cwd}\\src\\auth.ts` }, tool_use_id: "t1" });
  await wait(700);
  await send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_input: {}, tool_response: {}, tool_use_id: "t1", duration_ms: 700 });
  await send({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: `${cwd}\\src\\auth.ts` }, tool_use_id: "t2" });
  await wait(900);
  await send({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: {}, tool_response: {}, tool_use_id: "t2", duration_ms: 900 });
  await send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t3" });
  await wait(800);
  await send({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude cần quyền chạy Bash" });
  console.log("-> waiting (island nên tự bung và giữ nguyên)");
  await wait(6000);
  await send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t4" });
  await wait(900);
  await send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: {}, tool_response: { is_error: true }, tool_use_id: "t4", duration_ms: 900 });
  await send({ hook_event_name: "Stop", last_assistant_message: "Đã sửa xong." });
  console.log("-> done (tự thu lại sau vài giây)");
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  // Lệnh Codex (install-codex / uninstall-codex): codex-cli.ts tự bắt lỗi và trả mã thoát.
  const code = runCodexCli(cmd, rest);
  if (code !== null) { process.exitCode = code; return; }
  try {
    switch (cmd) {
      case "install-hooks": {
        // Sao chép hook.js vào ~/.agent-island/: đường dẫn ổn định và chứa "agent-island" để gỡ chính xác.
        mkdirSync(DATA_DIR, { recursive: true });
        const installed = join(DATA_DIR, "hook.js");
        copyFileSync(hookPath(), installed);
        deployPsHook(hookPath(), DATA_DIR);
        const r = install(CLAUDE_SETTINGS, installed, rest.includes("--permissions"));
        ensureToken();
        console.log(`Đã cài hook vào ${CLAUDE_SETTINGS}${r.backup ? `\nSao lưu: ${r.backup}` : ""}\nToken: ${TOKEN_FILE}\nPhiên Claude đang mở cần khởi động lại để nhận hook.${r.runtime ? "\nKhông tìm thấy Node.js: hook chạy bằng PowerShell có sẵn của Windows." : ""}${r.warning ? `\n⚠ ${r.warning}` : ""}`);
        break;
      }
      case "uninstall-hooks": {
        const r = uninstall(CLAUDE_SETTINGS);
        console.log(r.changed ? `Đã gỡ hook Agent Island.\nSao lưu: ${r.backup}` : "Không có hook Agent Island để gỡ.");
        break;
      }
      case "simulate":
        await simulate(rest);
        break;
      default:
        usage();
        process.exitCode = cmd ? 1 : 0;
    }
  } catch (e) {
    console.error((e instanceof SettingsError ? "Lỗi: " : "Lỗi không mong đợi: ") + (e as Error).message);
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
