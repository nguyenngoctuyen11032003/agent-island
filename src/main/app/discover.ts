import { planCloud, readCloudSessions } from "../../adapters/claude-cloud";
import { claudeConfigDir, planLive, readLiveClaudeSessions } from "../../adapters/claude-live";
import { DATA_DIR } from "../paths";
import { agentsSettings } from "./agents-hub";
import { log, store } from "./context";

/**
 * Tìm phiên Claude mà hook không báo: phiên trên máy đang mở sẵn (sổ phiên của Claude Code) và phiên đám mây của app Claude.
 * Chạy trong lượt quét định kỳ, TRƯỚC `store.sweep` để phiên đám mây đang chạy không bị coi là im lặng quá lâu.
 */
/** Kho dọn phiên im lặng quá 48 giờ; tab đang mở thật (còn trong sổ) thì dời mốc mỗi ngày một lần. */
const KEEP_OPEN_MS = 24 * 3600_000;
const added = new Set<string>();
const missing = new Map<string, number>();
let lastError = "";

export function discoverSessions(now = Date.now()): void {
  try {
    // Cùng công tắc mà đường hook tuân theo (snapshot.applyEnvelope).
    if (agentsSettings().adapters.claude === false) return;
    const alive = (pid: number) => store.pidAlive(pid);
    const live = readLiveClaudeSessions(claudeConfigDir(), alive, [DATA_DIR]);
    const local = planLive(live, store.all(), added, alive, now);
    for (const ev of local.events) store.apply(ev);
    for (const t of local.titles) store.patch(t.id, { title: t.title });
    for (const l of live) {
      const s = store.get(l.sessionId);
      if (!s || now - s.lastEventAt <= KEEP_OPEN_MS) continue;
      // "Im lặng" mà sổ báo không bận: đưa về nghỉ trước, nếu không việc dời mốc sẽ lật nó thành "đang chạy" mỗi ngày.
      if (s.state === "stale" && !l.busy) store.apply({ sessionId: s.id, type: "interrupt", source: s.source, ts: now, inferred: true });
      store.touch(l.sessionId, now);
    }

    const known = new Map(store.all().map((s) => [s.id, { state: s.state, lastEventAt: s.lastEventAt }]));
    const cloud = planCloud(readCloudSessions(now), known, missing, now);
    for (const ev of cloud.events) store.apply(ev);
    for (const id of cloud.touch) store.touch(id, now);
    for (const t of cloud.titles) if (store.get(t.id)?.title !== t.title) store.patch(t.id, { title: t.title });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== lastError) { lastError = msg; log(`[discover] ${msg}`); }
  }
}
