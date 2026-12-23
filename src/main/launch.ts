import { execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import type { LaunchOptions } from "../core/agent-types";
import { isLocalSource, launchTargets, resolveLaunch, type LaunchSource } from "./launch-targets";
import { isModelId } from "./providers/models";

export type LaunchAgent = "claude" | "codex";
export const LAUNCH_AGENTS: LaunchAgent[] = ["claude", "codex"];

export interface LaunchPlan { file: string; args: string[]; env: Record<string, string>; cwd: string }

/** Kiểm tra tác vụ: không rỗng, vừa phải, không bắt đầu bằng "-" (sẽ bị đọc thành cờ của agent). */
export function validTask(task: unknown): task is string {
  return typeof task === "string" && task.trim().length > 0 && task.length <= 4000 && !task.trim().startsWith("-") && !/\u0000/.test(task);
}

/**
 * Đoạn PowerShell đặt tác vụ vào `$t` để khi gọi agent nó là ĐÚNG MỘT đối số. PowerShell 5.1 không thoát dấu " khi gọi chương trình: "sửa "a b" ngay" sẽ
 * vỡ thành nhiều đối số (mất nửa câu, chữ trong nháy có thể thành cờ). Thoát theo luật của Windows (\" ); agent cài dạng .cmd còn qua cmd.exe
 * nên đổi nháy kép thành nháy đơn. Không chứa ký tự " vì chuỗi này đi qua `cmd /c start`.
 */
const psTask = (name: "claude" | "codex"): string =>
  `$q=[string][char]34; $t=$env:AGENT_ISLAND_TASK; if((Get-Command ${name}).Source -match '\\.(cmd|bat)$'){$t=$t.Replace($q,[string][char]39)}else{$t=$t -replace ('(\\\\*)'+$q),('$1$1\\'+$q)}; if($t.EndsWith('\\')){$t+=' '}; `;

/** Hình dạng dòng lệnh: chỉ cờ, KHÔNG có giá trị (giá trị nằm ở biến môi trường), nên không thể đưa dữ liệu ngoài vào lệnh qua hàm này. */
export interface LaunchShape { model: boolean; resume: "none" | "resume" | "fork" }
/** Dòng lệnh PowerShell, ghép từ các mẩu hằng. Test liệt kê đủ mọi tổ hợp (tests/launch.test.ts). */
export function launchCommand(agent: LaunchAgent, s: LaunchShape): string {
  const codex = agent === "codex";
  const name = codex ? "codex" : "claude";
  const parts: string[] = [`& ${name}`];
  if (codex && s.resume !== "none") parts.push(s.resume === "fork" ? "fork" : "resume");
  if (s.model) parts.push("--model $env:AGENT_ISLAND_MODEL");
  if (s.resume !== "none") parts.push(codex ? "$env:AGENT_ISLAND_SESSION" : "--resume $env:AGENT_ISLAND_SESSION");
  if (!codex && s.resume === "fork") parts.push("--fork-session");
  parts.push("$t");
  return psTask(name) + parts.join(" ");
}

/**
 * Kế hoạch mở terminal mới chạy agent. Tác vụ đi qua BIẾN MÔI TRƯỜNG chứ không ghép vào dòng lệnh,
 * nên không có chuyện tiêm lệnh qua dấu nháy, `&`, `;`, `$(...)`. PowerShell bung biến thành đúng một đối số.
 * Model và id phiên cũng đi bằng biến môi trường; dòng lệnh chỉ có các mẩu cố định dưới đây.
 */
export function buildLaunch(agent: LaunchAgent, task: string, cwd: string, platform: NodeJS.Platform = process.platform, extra: { model?: string; resume?: { id: string; fork: boolean } } = {}): LaunchPlan | null {
  if (!LAUNCH_AGENTS.includes(agent) || !validTask(task)) return null;
  if (extra.model && !isModelId(extra.model)) return null;
  if (extra.resume && !/^[0-9a-f-]{36}$/i.test(extra.resume.id)) return null;
  const env: Record<string, string> = { AGENT_ISLAND_TASK: task.trim(), ...(extra.model ? { AGENT_ISLAND_MODEL: extra.model } : {}), ...(extra.resume ? { AGENT_ISLAND_SESSION: extra.resume.id } : {}) };
  const shape: LaunchShape = { model: !!extra.model, resume: extra.resume ? (extra.resume.fork ? "fork" : "resume") : "none" };
  if (platform === "win32") {
    return { file: "cmd.exe", args: ["/c", "start", "", "powershell.exe", "-NoLogo", "-NoExit", "-Command", launchCommand(agent, shape)], env, cwd };
  }
  return null; // macOS/Linux: chưa làm
}

function which(agent: LaunchAgent): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(process.platform === "win32" ? "where.exe" : "which", [agent], { windowsHide: true, timeout: 3000 }, (err) => resolve(!err));
  });
}

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** Thư mục của phiên gần nhất của agent đó (còn tồn tại), nếu không thì thư mục người dùng. */
export function launchFolder(sessions: Array<{ source: string; cwd: string; lastEventAt: number; envLabel?: string }>, agent: LaunchAgent): string {
  const want = (s: { source: string }) => (agent === "codex" ? s.source === "codex" : s.source !== "codex");
  const best = sessions.filter((s) => want(s) && isLocalSource(s) && isDir(s.cwd)).sort((a, b) => b.lastEventAt - a.lastEventAt)[0];
  return best?.cwd ?? homedir();
}

/** Tìm thư mục của một dự án theo TÊN trong các phiên đã thấy (không bao giờ nhận đường dẫn từ bên ngoài). */
export function resolveProject(name: string, sessions: Array<{ projectName: string; cwd: string; lastEventAt: number }>): string | null {
  const want = name.trim().toLowerCase();
  if (!want) return null;
  const hit = sessions
    .filter((s) => s.cwd && (s.projectName.toLowerCase() === want || (s.cwd.split(/[\\/]/).filter(Boolean).pop() ?? "").toLowerCase() === want) && isDir(s.cwd))
    .sort((a, b) => b.lastEventAt - a.lastEventAt)[0];
  return hit?.cwd ?? null;
}

/** Mã kết quả khởi chạy: renderer dịch theo ngôn ngữ (message tiếng Việt giữ lại cho trợ lý/giọng nói). */
export type LaunchReason = "badAgent" | "badTask" | "winOnly" | "notFound" | "unknownProject" | "unknownFolder" | "badSession" | "badModel" | "failed" | "opened";
export interface LaunchResult { ok: boolean; message: string; reason?: LaunchReason; detail?: string }

export async function launchAgent(agent: LaunchAgent, task: string, sessions: Parameters<typeof launchFolder>[0] & Parameters<typeof resolveProject>[1], project?: string, opts: LaunchOptions = {}, targets = () => launchTargets(sessions as LaunchSource[])): Promise<LaunchResult> {
  if (!LAUNCH_AGENTS.includes(agent)) return { ok: false, message: "Agent không hợp lệ.", reason: "badAgent" };
  if (!validTask(task)) return { ok: false, message: "Tác vụ không hợp lệ (trống, quá dài, hoặc bắt đầu bằng “-”).", reason: "badTask" };
  if (opts.model && !isModelId(opts.model)) return { ok: false, message: "Model không hợp lệ.", reason: "badModel" };
  const pick = opts.folder !== undefined || opts.sessionId !== undefined ? resolveLaunch(agent, opts, targets()) : null;
  if (pick && !pick.ok) return pick.reason === "badSession"
    ? { ok: false, message: "Phiên này không tiếp tục được nữa (đang chạy, hoặc bản ghi không còn).", reason: "badSession" }
    : { ok: false, message: "Thư mục này không có trong danh sách. Hãy chọn lại.", reason: "unknownFolder" };
  if (process.platform !== "win32") return { ok: false, message: "Khởi chạy từ island hiện chỉ hỗ trợ Windows.", reason: "winOnly" };
  if (!(await which(agent))) return { ok: false, message: `Không tìm thấy lệnh “${agent}” trong PATH.`, reason: "notFound", detail: agent };
  let folder = launchFolder(sessions, agent);
  if (pick?.ok && pick.folder) folder = pick.folder;
  else if (project) {
    const found = resolveProject(project, sessions);
    if (!found) return { ok: false, message: `Không biết dự án “${project}”. Chỉ giao việc được cho dự án đã từng chạy Claude/Codex trên máy này.`, reason: "unknownProject", detail: project };
    folder = found;
  }
  const plan = buildLaunch(agent, task, folder, process.platform, { ...(opts.model ? { model: opts.model } : {}), ...(pick?.ok && pick.resume ? { resume: pick.resume } : {}) });
  if (!plan || !existsSync(folder)) return { ok: false, message: "Không khởi chạy được.", reason: "failed" };
  try {
    const child = spawn(plan.file, plan.args, { cwd: plan.cwd, env: { ...process.env, ...plan.env }, detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return { ok: true, message: `Đã mở ${agent} trong ${folder}`, reason: "opened", detail: folder };
  } catch (e) { return { ok: false, message: (e as Error).message, reason: "failed" }; }
}
