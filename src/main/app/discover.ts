import { join } from "node:path";
import { planCloud, readCloudSessions } from "../../adapters/claude-cloud";
import { CODEX_TOOL_OPEN_MAX_MS, planCodex, recentRollouts } from "../../adapters/codex-discover";
import { codexHome, codexRunning } from "../../adapters/codex-sessions";
import { claudeConfigDir, planLive, readLiveClaudeSessions } from "../../adapters/claude-live";
import { releaseLog } from "../features/release";
import { DATA_DIR } from "../paths";
import { isSystemPaused } from "../power";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { agentsSettings } from "./agents-hub";
import { ctx, log, store } from "./context";

/**
 * Tìm phiên mà hook không báo: phiên Claude trên máy đang mở sẵn (sổ phiên của Claude Code), phiên đám mây của app Claude,
 * và phiên Codex (rollout vừa được ghi).
 * Chạy trong lượt quét định kỳ, TRƯỚC `store.sweep` để phiên đám mây đang chạy không bị coi là im lặng quá lâu.
 */
/** Kho dọn phiên im lặng quá 48 giờ; tab đang mở thật (còn trong sổ) thì dời mốc mỗi ngày một lần. */
const KEEP_OPEN_MS = 24 * 3600_000;
const added = new Set<string>();
const registered = new Map<string, number>();
const missing = new Map<string, number>();

type Source = "local" | "cloud" | "codex";
/** Mã phiên đang được áp, để log lỗi nói được phiên nào. */
type Mark = (sessionId: string) => void;
const lastError = new Map<Source, string>();

function discoverLocal(now: number, mark: Mark): void {
  const alive = (pid: number) => store.pidAlive(pid);
  const live = readLiveClaudeSessions(claudeConfigDir(), alive, [DATA_DIR]);
  const local = planLive(live, store.all(), added, alive, now, registered);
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

/** `tasklist` không chạy quá một lần mỗi ngần này, và chỉ khi có rollout vừa được ghi. */
const PROBE_TTL_MS = 60_000;
let probe: { at: number; running: boolean | undefined } | undefined;

async function discoverCodex(now: number, mark: Mark): Promise<void> {
  if (isSystemPaused()) return; // khóa màn hình / ngủ: không đọc đĩa, không spawn
  const quietMs = fragmentOf(ctx.settings, codexSettings).quietMin * 60_000;
  const rollouts = recentRollouts(join(codexHome(), "sessions"), now - Math.max(quietMs, CODEX_TOOL_OPEN_MAX_MS))
    .filter((r) => !r.cwd.toLowerCase().startsWith(DATA_DIR.toLowerCase())); // lượt Codex do chính island gọi
  if (!rollouts.length) return;
  if (!probe || now - probe.at >= PROBE_TTL_MS) probe = { at: now, running: await codexRunning() };
  for (const ev of planCodex(rollouts, store.all(), added, { now, codexRunning: probe.running, quietMs })) { mark(ev.sessionId); store.apply(ev); }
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

/**
 * Sổ phiên Claude và đệm đám mây được dò ngay trong lời gọi; Codex cần hỏi tiến trình nên xong khi lời hứa trả về.
 * Cùng công tắc mà đường hook tuân theo. Mỗi nguồn một khối riêng: nguồn này hỏng hay bị tắt không kéo theo nguồn kia.
 */
export function discoverSessions(now = Date.now()): Promise<void> {
  for (const [source, discover] of [["local", discoverLocal], ["cloud", discoverCloud]] as const) {
    let current = "";
    try {
      if (agentsSettings().adapters.claude === false) break;
      discover(now, (id) => { current = id; });
    } catch (e) {
      report(source, e, current);
    }
  }
  let current = "";
  return (async () => {
    if (agentsSettings().adapters.codex === false) return;
    await discoverCodex(now, (id) => { current = id; });
  })().catch((e: unknown) => report("codex", e, current));
}
