import { readDesktopSessions } from "../../adapters/desktop";
import { isInstalled, readSettings } from "../../cli/hooks-config";
import { CLAUDE_SETTINGS } from "../paths";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { codexSessionsToEnd } from "../features/codex";
import { ctx, log, modOn, store, transcripts } from "./context";

/** Đọc transcript để lấy token/tiêu đề cho các phiên; và nhãn desktop. */
export function enrich() {
  for (const s of store.all()) {
    if (!s.transcriptPath || (s.state === "ended" && s.stats.tokens !== undefined)) continue;
    const t = transcripts.read(s.transcriptPath);
    if (t) {
      if (t.tokens !== s.stats.tokens) store.setStats(s.id, { tokens: t.tokens });
      if (t.title && !s.title) store.patch(s.id, { title: t.title });
    }
  }
  for (const d of readDesktopSessions()) {
    const s = store.get(d.cliSessionId);
    if (s && s.source !== "desktop") store.patch(s.id, { source: "desktop", title: d.title });
  }
}

/** Hook của Claude Code. Codex có trang riêng (Cài đặt › Codex: codex:status / codex:hooks-install / codex:hooks-uninstall). */
export function hooksStatus(): { installed: boolean; error?: string } {
  try { return { installed: isInstalled(readSettings(CLAUDE_SETTINGS).data) }; }
  catch (e) { return { installed: false, error: (e as Error).message }; }
}

let codexSweeping = false;
export async function endDeadCodexSessions() {
  if (codexSweeping || !modOn("agents")) return;
  codexSweeping = true;
  try {
    const ids = await codexSessionsToEnd(store.all(), fragmentOf(ctx.settings, codexSettings).quietMin);
    const now = Date.now();
    for (const id of ids) if (store.get(id)?.state !== "ended") store.apply({ sessionId: id, type: "session_end", ts: now, source: "codex" });
  } catch (e) { log(`codex sweep: ${(e as Error).message}`); }
  finally { codexSweeping = false; }
}
