import { readDesktopSessions } from "../../adapters/desktop";
import { codexThreadNames } from "../../adapters/codex-titles";
import { readCodexRollout } from "../../adapters/codex-discover";
import { isInstalled, readSettings, installedRuntime } from "../../cli/hooks-config";
import { nodeAvailableCached } from "../../cli/node-detect";
import { CLAUDE_SETTINGS } from "../paths";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { codexSessionsToEnd } from "../features/codex";
import { turnHint } from "../../adapters/transcript";
import { newestTranscriptMtime } from "../../adapters/claude-live";
import { ctx, log, modOn, store, transcripts } from "./context";

/** Đọc transcript để lấy token/tiêu đề cho các phiên; và nhãn desktop. */
let enriching = false;
export async function enrich() {
  if (enriching) return; // lượt trước còn đang đọc: không đọc chồng cùng con trỏ
  enriching = true;
  try { await enrichOnce(); } finally { enriching = false; }
}

async function enrichOnce() {
  const live = new Set<string>();
  for (const s of store.all()) {
    if (s.transcriptPath && s.state !== "ended") live.add(s.transcriptPath);
    if (!s.transcriptPath || (s.state === "ended" && s.stats.tokens !== undefined)) continue;
    const t = await transcripts.readAsync(s.transcriptPath);
    if (t) {
      if (t.tokens !== s.stats.tokens) store.setStats(s.id, { tokens: t.tokens });
      // Tên phiên đổi theo thời gian (Claude đặt lại tên, bạn /rename): luôn theo bản mới nhất.
      if (t.title && t.title !== s.title) store.patch(s.id, { title: t.title });
      // Lượt đã dừng mà không có hook báo (Esc, từ chối ở terminal, mất Stop): transcript là bằng chứng. Chỉ đổi trạng thái, không kích hoạt việc tự động nào.
      const now = store.get(s.id);
      const busy = store.busy.has(s.id);
      // Duyệt thư mục agent phụ chỉ khi cần: sổ còn bận mà transcript đã ghi lượt xong.
      const activityAt = busy && t.turnEndAt !== undefined ? newestTranscriptMtime(s.transcriptPath) : undefined;
      const hint = now && turnHint(now, t, Date.now(), busy, activityAt || undefined);
      if (hint) store.apply(hint);
    }
  }
  transcripts.retain(live); // phiên đã kết thúc/bị dọn: giải phóng con trỏ + tập message id của transcript
  // Codex: tên luồng (thread_name) trong $CODEX_HOME/session_index.jsonl, khóa theo id phiên.
  const codex = store.all().filter((s) => (s.agent === "codex" || s.source === "codex") && s.state !== "ended");
  if (codex.length) {
    const names = codexThreadNames();
    for (const s of codex) { const n = names.get(s.id); if (n && n !== s.title) store.patch(s.id, { title: n }); }
  }
  for (const d of readDesktopSessions()) {
    const s = store.get(d.cliSessionId);
    if (s && (s.source !== "desktop" || (!s.title && d.title))) store.patch(s.id, { source: "desktop", title: d.title });
  }
}

/** Hook của Claude Code. Codex có trang riêng (Cài đặt › Codex: codex:status / codex:hooks-install / codex:hooks-uninstall). */
export function hooksStatus(): { installed: boolean; error?: string; powershell?: true; needsNode?: true } {
  try {
    const { data } = readSettings(CLAUDE_SETTINGS);
    const runtime = installedRuntime(data);
    // needsNode: hook gọi `node` mà máy không có Node.js, tức là đã "cài" nhưng không chạy được.
    return { installed: isInstalled(data), ...(runtime === "powershell" ? { powershell: true as const } : {}), ...(runtime === "node" && !nodeAvailableCached() ? { needsNode: true as const } : {}) };
  }
  catch (e) { return { installed: false, error: (e as Error).message }; }
}

let codexSweeping = false;
export async function endDeadCodexSessions() {
  if (codexSweeping || !modOn("agents")) return;
  codexSweeping = true;
  try {
    const sessions = store.all().map((s) => {
      const r = s.source === "codex" && s.state !== "ended" && s.transcriptPath ? readCodexRollout(s.transcriptPath) : null;
      return { ...s, lastEventAt: Math.max(s.lastEventAt, store.awakeSince), ...(r ? { transcriptMtime: r.mtime } : {}), openTool: !!r?.openTool || s.timeline.some((t) => t.open) };
    });
    const ids = await codexSessionsToEnd(sessions, fragmentOf(ctx.settings, codexSettings).quietMin);
    const now = Date.now();
    for (const id of ids) if (store.get(id)?.state !== "ended") store.apply({ sessionId: id, type: "session_end", ts: now, source: "codex", inferred: true });
  } catch (e) { log(`codex sweep: ${(e as Error).message}`); }
  finally { codexSweeping = false; }
}
