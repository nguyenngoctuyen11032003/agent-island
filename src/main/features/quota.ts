import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { CLAUDE_DIR, CLAUDE_SETTINGS, CODEX_DIR, DATA_DIR } from "../paths";
import { modOn, usageTracker } from "../app/context";
import { hookJsSource } from "../app/windows";
import { ClaudeLocalScanner, CodexLocalScanner } from "../../adapters/quota-scan";
import { readCodexUsage } from "../../adapters/codex-sessions";
import { disableStatusChain, enableStatusChain, MARK, statusLineInfo } from "../../cli/hooks-config";
import { deployPsHook } from "../../cli/ps-hook";
import { liveCodexWindows } from "../../core/codex-usage";
import type { LocalUsage } from "../../core/quota-local";
import type { StatusLineState } from "../../core/statusline-chain";
import type { UsageWindow } from "../../core/usage";

/**
 * Feature "quota" — hiển thị HẠN MỨC dùng token của Claude và Codex trong tab Agent.
 *   quota:get                       → QuotaView (số thật từ status line/rollout nếu có + ước tính token từ nhật ký cục bộ)
 *   quota:statusline-enable (confirm:true) → QuotaActionResult  (đặt hoặc NỐI status line của Claude Code để nhận % hạn mức; có sao lưu)
 *   quota:statusline-disable (confirm:true) → QuotaActionResult (khôi phục status line gốc của bạn)
 * Sự kiện: quota:changed (số liệu ước tính vừa tính xong / status line vừa đổi).
 *
 * Không mạng, không tốn chi phí, không đọc nội dung hội thoại (xem core/quota-local.ts). Việc đọc nhật ký chạy NỀN, tăng dần, và
 * chỉ chạy khi giao diện hỏi (quota:get) — không có bộ hẹn giờ thường trú, không tốn CPU khi không ai xem.
 */

export interface QuotaClaude {
  /** Số % thật lần cuối nghe được từ status line (lưu ra đĩa để còn sau khi khởi động lại app). Số đang sống thì lấy từ snapshot.usage. */
  saved: { windows: UsageWindow[]; updated: number } | null;
  /** Token ước tính từ ~/.claude/projects (null = chưa có/không đọc được). */
  local: LocalUsage | null;
  statusline: { state: StatusLineState | "error"; hook: boolean; message?: string };
}
export interface QuotaCodex {
  windows: UsageWindow[];
  at?: number;
  /** Người dùng tắt "đọc giới hạn dùng của Codex" trong Cài đặt. */
  disabled?: boolean;
  local: LocalUsage | null;
}
export interface QuotaView { readAt: number; scanning: boolean; claude: QuotaClaude; codex: QuotaCodex }
export type QuotaActionResult =
  | { ok: true; changed: boolean; backup: string | null; state: StatusLineState }
  | { ok: false; error: "confirm" | "target" | "unsupported" | "too-long" | "bad-json" | "failed"; message: string };

const SAVED_FILE = () => join(DATA_DIR, "usage-last.json");
const REFRESH_MIN = 45_000;
const SAVE_DEBOUNCE = 5_000;

interface Saved { windows: UsageWindow[]; updated: number }

/** Đọc số % đã lưu (chỉ giữ cửa sổ có số hợp lệ). Hỏng → null. */
export function loadSaved(file: string): Saved | null {
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { claude?: { windows?: unknown; updated?: unknown } };
    const c = j.claude;
    if (!c || !Array.isArray(c.windows) || typeof c.updated !== "number" || !Number.isFinite(c.updated)) return null;
    const windows = (c.windows as UsageWindow[]).filter((w) => w && Number.isFinite(w.minutes) && w.minutes > 0 && Number.isFinite(w.used) && w.used >= 0)
      .map((w) => ({ minutes: w.minutes, used: w.used, ...(typeof w.resetsAt === "number" && Number.isFinite(w.resetsAt) ? { resetsAt: w.resetsAt } : {}) }));
    return windows.length ? { windows, updated: c.updated } : null;
  } catch { return null; }
}

export function saveSaved(file: string, s: Saved): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ claude: s }) + "\n");
  renameSync(tmp, file);
}

/** Cửa sổ còn hiệu lực (chưa qua giờ reset) kèm "đầy sau…" tính lại theo giờ hiện tại. */
export const liveSaved = (s: Saved | null, now: number): Saved | null => {
  if (!s) return null;
  const windows = liveCodexWindows(s.windows, now);
  return windows.length ? { windows, updated: s.updated } : null;
};

const key = (ws: UsageWindow[]) => JSON.stringify(ws.map((w) => [w.minutes, Math.round(w.used), w.resetsAt ?? 0]));

/** `refreshMs`: chỉ để test rút ngắn thời gian tối thiểu giữa hai lần quét. */
export function register(ctx: FeatureContext, refreshMs: number = REFRESH_MIN): void {
  const hookTarget = () => join(DATA_DIR, "hook.js");
  const claudeScan = new ClaudeLocalScanner(CLAUDE_DIR);
  const codexScan = new CodexLocalScanner(CODEX_DIR);
  let saved: Saved | null = loadSaved(SAVED_FILE());
  let scanning = false;
  let lastRun = 0;
  let lastKey = "";
  let timer: ReturnType<typeof setTimeout> | null = null;

  // Lưu số % thật của Claude (chỉ số) để sau khi khởi động lại app vẫn còn hiện (status line chỉ báo khi có tin nhắn mới).
  let pending: ReturnType<typeof setTimeout> | null = null;
  usageTracker.onChange = (agent, info) => {
    if (agent !== "claude" || !info || !info.windows.length) return;
    const next: Saved = { windows: info.windows.map(({ minutes, used, resetsAt }) => ({ minutes, used, ...(resetsAt !== undefined ? { resetsAt } : {}) })), updated: info.updated };
    if (saved && key(saved.windows) === key(next.windows)) return;
    saved = next;
    if (pending) return;
    pending = setTimeout(() => { pending = null; try { if (saved) saveSaved(SAVED_FILE(), saved); } catch (e) { ctx.log(`không lưu được số hạn mức Claude: ${(e as Error).message}`); } }, SAVE_DEBOUNCE);
    pending.unref?.();
  };

  const wantsCodex = () => fragmentOf(ctx.settings(), codexSettings).readUsage;

  /** Quét tăng dần tới khi xong (nhường CPU giữa các khối); xong thì báo giao diện nếu số đổi. */
  const run = async () => {
    if (scanning) return;
    scanning = true;
    try {
      for (let guard = 0; guard < 400; guard++) {
        const now = Date.now();
        const a = modOn("agents") ? await claudeScan.tick(now) : { more: false };
        const b = wantsCodex() ? await codexScan.tick(now) : { more: false };
        if (!a.more && !b.more) break;
        await new Promise((r) => setTimeout(r, 50)); // nhả CPU giữa các lượt
      }
    } catch (e) { ctx.log(`không đọc được nhật ký cục bộ để ước tính hạn mức: ${(e as Error).message}`); }
    finally {
      scanning = false;
      lastRun = Date.now();
      const k = JSON.stringify([claudeScan.summary(lastRun), codexScan.summary(lastRun)]);
      if (k !== lastKey) { lastKey = k; ctx.broadcast("quota:changed"); }
    }
  };
  const kick = () => {
    if (scanning || timer || Date.now() - lastRun < refreshMs) return;
    timer = setTimeout(() => { timer = null; void run(); }, 50);
    timer.unref?.();
  };

  const localOf = (s: LocalUsage | null | undefined): LocalUsage | null => (s && (s.last > 0 || s.d7 > 0) ? s : null);

  const view = (): QuotaView => {
    kick();
    const now = Date.now();
    const cu = wantsCodex() ? readCodexUsage(CODEX_DIR) : null;
    const si = statusLineInfo(CLAUDE_SETTINGS);
    return {
      readAt: now,
      scanning,
      claude: {
        saved: liveSaved(saved, now),
        local: modOn("agents") ? localOf(claudeScan.summary(now)) : null,
        statusline: "error" in si ? { state: "error", hook: existsSync(hookTarget()), message: si.error } : { state: si.state, hook: existsSync(hookTarget()) },
      },
      codex: wantsCodex()
        ? { windows: cu ? liveCodexWindows(cu.windows, now) : [], ...(cu?.at ? { at: cu.at } : {}), local: localOf(codexScan.summary(now)) }
        : { windows: [], disabled: true, local: null },
    };
  };

  const act = (confirm: unknown, fn: () => QuotaActionResult): QuotaActionResult => {
    if (confirm !== true) return { ok: false, error: "confirm", message: "cần xác nhận" };
    const r = fn();
    if (r.ok) ctx.broadcast("quota:changed");
    return r;
  };

  ctx.handle("quota:get", (): QuotaView => view());
  ctx.handle("quota:statusline-enable", (_e, confirm: unknown): QuotaActionResult => act(confirm, () => {
    const target = hookTarget();
    // Thư mục dữ liệu tùy chỉnh không chứa "agent-island": sau này không nhận ra được mục của ta để gỡ → không ghi.
    if (!target.toLowerCase().includes(MARK)) return { ok: false, error: "target", message: "hook-target-not-recognizable" };
    try {
      // hook.js đã cài phải là bản biết "nối" (--chain): nếu không, status line của bạn sẽ im lặng. Chép bản mới nhất trước khi ghi settings.
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(hookJsSource(), target);
      if (process.platform === "win32") deployPsHook(hookJsSource(), DATA_DIR);
    } catch (e) { return { ok: false, error: "failed", message: (e as Error).message }; }
    return enableStatusChain(CLAUDE_SETTINGS, target);
  }));
  ctx.handle("quota:statusline-disable", (_e, confirm: unknown): QuotaActionResult => act(confirm, () => disableStatusChain(CLAUDE_SETTINGS)));
}
