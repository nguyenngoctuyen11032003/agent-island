import { join } from "node:path";
import { planCloud, readCloudSessions, watchCloudCache } from "../../adapters/claude-cloud";
import { CODEX_RUNNING_QUIET_MS, CODEX_TOOL_OPEN_MAX_MS, planCodex, readCodexRollout, recentRollouts, turnMarked, type CodexRollout } from "../../adapters/codex-discover";
import { codexThreadNames } from "../../adapters/codex-titles";
import { codexOrigin } from "../../adapters/codex";
import { watchDirs } from "../../adapters/dir-watch";
import { codexHome, codexRunning } from "../../adapters/codex-sessions";
import { claudeConfigDir, GONE_MS, planLive, readLiveClaudeSessions } from "../../adapters/claude-live";
import { TranscriptReader } from "../../adapters/transcript";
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
/** Con trỏ riêng cho việc đối chiếu sổ phiên (đọc đồng bộ, tăng dần), tách khỏi con trỏ đếm token của enrich. */
const turns = new TranscriptReader();

type Source = "local" | "cloud" | "codex";
/** Mã phiên đang được áp, để log lỗi nói được phiên nào. */
type Mark = (sessionId: string) => void;
const lastError = new Map<Source, string>();

function discoverLocal(now: number, mark: Mark): void {
  const alive = (pid: number) => store.pidAlive(pid);
  const live = readLiveClaudeSessions(claudeConfigDir(), alive, [DATA_DIR]);
  store.busy = new Set(live.filter((l) => l.busy).map((l) => l.sessionId));
  const local = planLive(live, store.all(), added, alive, now, registered, {
    turnOf: (l) => (l.transcriptPath ? turns.read(l.transcriptPath) : null),
    storePrompt: () => ctx.settings.storePrompt,
  });
  turns.retain(new Set(live.flatMap((l) => l.transcriptPath ?? [])));
  for (const p of local.paths) { mark(p.id); store.patch(p.id, { transcriptPath: p.transcriptPath }); }
  // Tên việc: phiên đã có thì điền TRƯỚC sự kiện (thông báo "xong" lấy được tên), phiên vừa thêm thì điền sau.
  const nameTask = (t: { id: string; taskTitle: string }) => { mark(t.id); store.patch(t.id, { taskTitle: t.taskTitle }); };
  const fresh = local.tasks.filter((t) => !store.get(t.id));
  local.tasks.filter((t) => !fresh.includes(t)).forEach(nameTask);
  for (const ev of local.events) { mark(ev.sessionId); store.apply(ev); }
  fresh.forEach(nameTask);
  for (const t of local.titles) { mark(t.id); store.patch(t.id, { title: t.title }); }
  for (const l of live) {
    mark(l.sessionId);
    const s = store.get(l.sessionId);
    if (!s || now - s.lastEventAt <= KEEP_OPEN_MS) continue;
    // "Im lặng" mà sổ báo không bận: đưa về nghỉ trước, nếu không việc dời mốc sẽ lật nó thành "đang chạy" mỗi ngày.
    if (s.state === "stale" && !l.busy && !l.other) store.apply({ sessionId: s.id, type: "interrupt", source: s.source, ts: now, inferred: true });
    store.touch(l.sessionId, now);
  }
}

function discoverCloud(now: number, mark: Mark): void {
  const known = new Map(store.all().map((s) => [s.id, { state: s.state, lastEventAt: s.lastEventAt, cloudTurnAt: s.cloudTurnAt, cloudSettledAt: s.cloudSettledAt, cloudPending: s.cloudPending, doneAt: s.doneAt }]));
  const cloud = planCloud(readCloudSessions(now), known, missing, now);
  for (const ev of cloud.events) { mark(ev.sessionId); store.apply(ev); }
  for (const id of cloud.touch) { mark(id); store.touch(id, now); }
  for (const t of cloud.titles) { mark(t.id); if (store.get(t.id)?.title !== t.title) store.patch(t.id, { title: t.title }); }
  for (const t of cloud.turns) { mark(t.id); store.patch(t.id, { cloudTurnAt: t.startedAt }); }
  for (const t of cloud.settled) { mark(t.id); store.patch(t.id, { cloudSettledAt: t.at }); }
  for (const t of cloud.pending) { mark(t.id); store.patch(t.id, { cloudPending: t.pending }); }
}

/**
 * Cài mới (Agent đang ẩn): trên máy có phiên Claude/Codex tương tác THẬT không (sổ phiên, rollout vừa ghi). Chỉ đọc, không thêm gì vào kho.
 * Máy không chạy được hook nào vẫn nhờ đây mà tab Agent tự bật.
 */
export function hasRealAgentSession(now = Date.now()): boolean {
  const { adapters } = agentsSettings();
  try {
    if (adapters.claude !== false && readLiveClaudeSessions(claudeConfigDir(), (pid) => store.pidAlive(pid), [DATA_DIR]).length) return true;
    return adapters.codex !== false && recentRollouts(join(codexHome(), "sessions"), now - CODEX_RUNNING_QUIET_MS).filter(notOurs).some((r) => codexOrigin(r.originator) !== "exec");
  } catch (e) {
    report("local", e, "");
    return false;
  }
}

/** Đệm của app Claude đổi thì dò lại ngay (khoảng 1 giây), không chờ lượt quét 20 giây. */
export function watchCloudSessions(enabled: () => boolean): { refresh(): void; close(): void } {
  return watchCloudCache(() => {
    if (isSystemPaused() || !enabled() || agentsSettings().adapters.claude === false) return;
    let current = "";
    try { discoverCloud(Date.now(), (id) => { current = id; }); } catch (e) { report("cloud", e, current); }
  });
}

/** `tasklist` không chạy quá một lần mỗi ngần này, và chỉ khi có rollout vừa được ghi. */
const PROBE_TTL_MS = 60_000;
let probe: { at: number; running: boolean | undefined } | undefined;

async function discoverCodex(now: number, mark: Mark): Promise<void> {
  if (isSystemPaused()) return; // khóa màn hình / ngủ: không đọc đĩa, không spawn
  const quietMs = fragmentOf(ctx.settings, codexSettings).quietMin * 60_000;
  const rollouts = recentRollouts(join(codexHome(), "sessions"), now - Math.max(quietMs, CODEX_TOOL_OPEN_MAX_MS)).filter(notOurs);
  if (!rollouts.length) return;
  if (!probe || now - probe.at >= PROBE_TTL_MS) probe = { at: now, running: await codexRunning() };
  applyCodex(rollouts, now, probe.running, quietMs, mark);
}

const notOurs = (r: CodexRollout) => !r.cwd.toLowerCase().startsWith(DATA_DIR.toLowerCase()); // lượt Codex do chính island gọi

function applyCodex(rollouts: readonly CodexRollout[], now: number, running: boolean | undefined, quietMs: number, mark: Mark): void {
  for (const ev of planCodex(rollouts, store.all(), added, { now, codexRunning: running, quietMs })) { mark(ev.sessionId); store.apply(ev); }
}

/** Gộp các lần ghi trước khi đọc: sổ Claude ít đổi; rollout Codex được ghi liên tục lúc đang làm. */
const REGISTRY_GAP_MS = 250;
const ROLLOUT_GAP_MS = 500;
/** Sau khi sổ đổi, dò thêm một lần: xác nhận phiên vắng đã đóng thật, và transcript kịp ghi dấu Esc. */
const REGISTRY_RECHECK_MS = GONE_MS + 100;
/** Kiểm PID còn sống (một lời gọi hệ điều hành cho mỗi phiên, không spawn gì). */
const PID_CHECK_MS = 2000;

/**
 * Không chờ lượt quét 20 giây: sổ phiên Claude và rollout Codex đổi thì dò ngay; tiến trình của một phiên thoát thì quét kho ngay.
 * `settled` (đọc transcript) chạy sau lần dò xác nhận. `refresh` gắn theo dõi cho thư mục mới xuất hiện.
 */
export function watchLocalSessions(enabled: () => boolean, settled: () => void): { refresh(): void; close(): void } {
  const on = (adapter: "claude" | "codex") => !isSystemPaused() && enabled() && agentsSettings().adapters[adapter] !== false;
  const guard = (source: Source, run: (mark: Mark) => void) => {
    let current = "";
    try { run((id) => { current = id; }); } catch (e) { report(source, e, current); }
  };
  const local = () => guard("local", (mark) => discoverLocal(Date.now(), mark));
  let recheck: ReturnType<typeof setTimeout> | undefined;
  const registry = watchDirs(() => [join(claudeConfigDir(), "sessions")], () => {
    if (!on("claude")) return;
    local();
    clearTimeout(recheck);
    recheck = setTimeout(() => { if (on("claude")) { local(); settled(); } }, REGISTRY_RECHECK_MS);
    recheck.unref?.();
  }, { gapMs: REGISTRY_GAP_MS });
  const offsets = new Map<string, number>();
  const known = new Map<string, string>(); // đường rollout → mã phiên đã đọc
  /** Đang làm thì rollout được ghi liên tục: phiên đã biết mà phần mới không đổi lượt thì khỏi đọc và phân tích lại. */
  const worthReading = (f: string) => {
    const marked = turnMarked(f, offsets);
    const s = store.get(known.get(f) ?? "");
    return marked || !s || s.state === "ended";
  };
  const rollouts = watchDirs(() => [join(codexHome(), "sessions")], (files) => {
    if (!on("codex")) return;
    guard("codex", (mark) => {
      const changed = files.filter(worthReading).flatMap((f) => { const r = readCodexRollout(f); if (r) known.set(f, r.sessionId); return r ?? []; }).filter(notOurs);
      if (!changed.length) return;
      // Rollout vừa được ghi = codex đang chạy: không cần hỏi `tasklist`.
      applyCodex(changed, Date.now(), undefined, fragmentOf(ctx.settings, codexSettings).quietMin * 60_000, mark);
      const names = codexThreadNames();
      for (const r of changed) { const n = names.get(r.sessionId); if (n && store.get(r.sessionId) && store.get(r.sessionId)!.title !== n) store.patch(r.sessionId, { title: n }); }
    });
  }, { gapMs: ROLLOUT_GAP_MS, recursive: true, match: (f) => /(^|[\\/])rollout-[^\\/]*\.jsonl$/.test(f) });
  const pids = setInterval(() => {
    if (isSystemPaused() || !enabled()) return;
    // Phiên "proc-" do lượt dò tiến trình tự báo xong rồi mới kết thúc: không đụng.
    if (store.all().some((s) => s.state !== "ended" && s.pid && !s.envLabel && !s.pidSuspect && !s.id.startsWith("proc-") && !store.pidAlive(s.pid))) store.sweep();
  }, PID_CHECK_MS);
  pids.unref?.();
  return {
    refresh() { registry.refresh(); rollouts.refresh(); },
    close() { clearInterval(pids); clearTimeout(recheck); registry.close(); rollouts.close(); },
  };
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
  if (agentsSettings().adapters.claude === false) store.busy = new Set();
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
