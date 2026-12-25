import { planCloud, readCloudSessions } from "../../adapters/claude-cloud";
import { claudeConfigDir, planLive, readLiveClaudeSessions } from "../../adapters/claude-live";
import { releaseLog } from "../features/release";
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

type Source = "local" | "cloud";
/** Mã phiên đang được áp, để log lỗi nói được phiên nào. */
type Mark = (sessionId: string) => void;
const lastError = new Map<Source, string>();

function discoverLocal(now: number, mark: Mark): void {
  const alive = (pid: number) => store.pidAlive(pid);
  const live = readLiveClaudeSessions(claudeConfigDir(), alive, [DATA_DIR]);
  const local = planLive(live, store.all(), added, alive, now);
  for (const ev of local.events) { mark(ev.sessionId); store.apply(ev); }
  for (const t of local.titles) { mark(t.id); store.patch(t.id, { title: t.title }); }
  for (const l of live) {
    mark(l.sessionId);
    const s = store.get(l.sessionId);
    if (!s || now - s.lastEventAt <= KEEP_OPEN_MS) continue;
    // "Im lặng" mà sổ báo không bận: đưa về nghỉ trước, nếu không việc dời mốc sẽ lật nó thành "đang chạy" mỗi ngày.
    if (s.state === "stale" && !l.busy) store.apply({ sessionId: s.id, type: "interrupt", source: s.source, ts: now, inferred: true });
    store.touch(l.sessionId, now);
  }
}

function discoverCloud(now: number, mark: Mark): void {
  const known = new Map(store.all().map((s) => [s.id, { state: s.state, lastEventAt: s.lastEventAt, cloudTurnAt: s.cloudTurnAt }]));
  const cloud = planCloud(readCloudSessions(now), known, missing, now);
  for (const ev of cloud.events) { mark(ev.sessionId); store.apply(ev); }
  for (const id of cloud.touch) { mark(id); store.touch(id, now); }
  for (const t of cloud.titles) { mark(t.id); if (store.get(t.id)?.title !== t.title) store.patch(t.id, { title: t.title }); }
  for (const t of cloud.turns) { mark(t.id); store.patch(t.id, { cloudTurnAt: t.startedAt }); }
}

/**
 * Lỗi ghi vào log của app (cả bản đóng gói), mỗi lỗi một lần. Chỉ loại lỗi, mã phiên và trạng thái: lời báo lỗi có thể chứa
 * nội dung cuộc trò chuyện.
 */
function report(source: Source, e: unknown, sessionId: string): void {
  const kind = e instanceof Error ? [e.name, (e as NodeJS.ErrnoException).code].filter(Boolean).join(" ") : typeof e;
  const state = sessionId ? ` id=${sessionId} state=${store.get(sessionId)?.state ?? "new"}` : "";
  const line = `[discover] ${source} failed: ${kind}${state}`;
  if (lastError.get(source) === line) return;
  lastError.set(source, line);
  log(line);
  releaseLog().write("warn", line);
}

export function discoverSessions(now = Date.now()): void {
  // Mỗi nguồn một khối riêng: nguồn này hỏng không tắt nguồn kia.
  for (const [source, discover] of [["local", discoverLocal], ["cloud", discoverCloud]] as const) {
    let current = "";
    try {
      // Cùng công tắc mà đường hook tuân theo (snapshot.applyEnvelope).
      if (agentsSettings().adapters.claude === false) return;
      discover(now, (id) => { current = id; });
    } catch (e) {
      report(source, e, current);
    }
  }
}
