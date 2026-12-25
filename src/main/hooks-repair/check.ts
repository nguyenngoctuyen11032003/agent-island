import { existsSync } from "node:fs";
import { BACKGROUND_EVENTS, EVENTS, hookCommand, install, MARK as CLAUDE_MARK, PERMISSION_EVENT, readSettings } from "../../cli/hooks-config";
import { CODEX_EVENTS, CODEX_PERMISSION_EVENT, codexHookCommand, installCodexHooks, MARK as CODEX_MARK, readCodexHooks } from "../../cli/codex-hooks-config";
import { analyzeHooks, type HookAgent, type HookDrift } from "../../core/startup-hooks";

/**
 * Kiểm / sửa hook của Agent Island trong cấu hình của Claude Code và Codex (g12-install). Không import electron: đường dẫn, kiểm tệp tồn tại,
 * kiểm Node truyền vào nên thử được bằng CLAUDE_CONFIG_DIR/CODEX_HOME tạm.
 *
 * `checkHooks` CHỈ ĐỌC. `repairHook` chỉ gọi khi người dùng đã đồng ý (hộp thoại hoặc bấm nút): dùng đúng trình ghi của hook-config
 * (chỉ đụng mục của Agent Island, giữ nguyên mục khác, tạo `.agent-island.bak` có dấu thời gian, ghi tệp tạm rồi đổi tên).
 */
export interface HookPaths {
  claudeSettings: string;
  codexHooks: string;
  /** hook.js đã chép (thường ~/.agent-island/hook.js): đường dẫn ổn định mà lệnh hook phải trỏ tới. */
  hookTarget: string;
  platform?: NodeJS.Platform;
}

export interface HookCheck {
  agent: HookAgent;
  /** Tệp cấu hình (đường dẫn thật, chỉ dùng trong main). */
  file: string;
  drift?: HookDrift;
  /** Không đọc/phân tích được tệp (JSON hỏng, cấu trúc lạ): không đụng vào, chỉ báo. */
  error?: string;
}

export interface CheckDeps {
  scriptExists?: (p: string) => boolean;
  /** Agent nào người dùng muốn duyệt quyền trên island. */
  wantPermission?: Partial<Record<HookAgent, boolean>>;
}

/**
 * Mục của Agent Island được nhận diện bằng chuỗi MARK trong lệnh hook (cả khi gỡ hook). Nếu hook.js đích có đường dẫn không chứa MARK
 * (AGENT_ISLAND_HOME tùy chỉnh, chỉ dùng khi thử), hook ghi ra sẽ không còn được nhận diện/gỡ được → không tự sửa, chỉ báo.
 */
export const targetRecognizable = (hookTarget: string): boolean => hookTarget.toLowerCase().includes(CLAUDE_MARK);

export function checkHooks(p: HookPaths, d: CheckDeps = {}): HookCheck[] {
  const scriptExists = d.scriptExists ?? ((x: string) => existsSync(x));
  const out: HookCheck[] = [];
  if (!targetRecognizable(p.hookTarget)) {
    const error = `đường dẫn hook.js không chứa "${CLAUDE_MARK}" (thư mục dữ liệu tùy chỉnh): không tự sửa hook`;
    return [{ agent: "claude", file: p.claudeSettings, error }, { agent: "codex", file: p.codexHooks, error }];
  }
  try {
    const { data } = readSettings(p.claudeSettings);
    const cmd = hookCommand(p.hookTarget);
    out.push({ agent: "claude", file: p.claudeSettings, drift: analyzeHooks({ agent: "claude", data, expectedCommand: cmd, expectedPath: p.hookTarget, events: EVENTS, asyncEvents: BACKGROUND_EVENTS, permissionEvent: PERMISSION_EVENT, wantPermission: d.wantPermission?.claude, mark: CLAUDE_MARK, scriptExists, expectedStatusCommand: `${cmd} --status` }) });
  } catch (e) { out.push({ agent: "claude", file: p.claudeSettings, error: (e as Error).message }); }
  try {
    const { data } = readCodexHooks(p.codexHooks);
    out.push({ agent: "codex", file: p.codexHooks, drift: analyzeHooks({ agent: "codex", data, expectedCommand: codexHookCommand(p.hookTarget, p.platform), expectedPath: p.hookTarget, events: CODEX_EVENTS.filter((e) => e !== CODEX_PERMISSION_EVENT), permissionEvent: CODEX_PERMISSION_EVENT, wantPermission: d.wantPermission?.codex, mark: CODEX_MARK, scriptExists }) });
  } catch (e) { out.push({ agent: "codex", file: p.codexHooks, error: (e as Error).message }); }
  return out;
}

export type RepairResult = { ok: true; changed: boolean; backup: string | null; warning?: string } | { ok: false; error: string };

export interface RepairDeps {
  /** Chép hook.js của app tới hookTarget (bản hook mới nhất). Ném lỗi nếu không chép được. */
  copyHook(): void;
  hasNode?: () => boolean;
}

/** Sửa hook của MỘT agent theo trạng thái lệch đã phát hiện (giữ nguyên việc có hook xin quyền hay không). Không ném. */
export function repairHook(agent: HookAgent, p: HookPaths, drift: Pick<HookDrift, "withPermission">, d: RepairDeps): RepairResult {
  if (!targetRecognizable(p.hookTarget)) return { ok: false, error: "hook-target-not-recognizable" };
  try {
    d.copyHook();
    if (agent === "claude") {
      const r = install(p.claudeSettings, p.hookTarget, drift.withPermission, d.hasNode);
      return { ok: true, changed: true, backup: r.backup, ...(r.warning ? { warning: r.warning } : {}) };
    }
    const r = installCodexHooks(p.codexHooks, p.hookTarget, { permissions: drift.withPermission, ...(p.platform ? { platform: p.platform } : {}) });
    return { ok: true, changed: r.changed, backup: r.backup };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}
