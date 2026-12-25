import type { HookEnvelope } from "../../adapters/hooks";
import { normalizeEnvelope } from "../../adapters/registry";
import type { RemoteEnv } from "../../core/agent-types";
import { readOriginator } from "../../adapters/codex-sessions";
import { arbitrate, nextWake } from "../../core/arbiter";
import type { Activity } from "../../core/activity";
import { buildRoster, holdsDone, sessionsAwaitingChildren, type AgentRoster } from "../../core/agent-roster";
import { boardActivities, buildBoard, EMPTY_BOARD, type AgentBoard } from "../../core/agent-board";
import { isBackgroundSession } from "../../core/agent-identity";
import type { AgentEvent, Session, SessionView, Snapshot } from "../../core/types";
import { slimSessions } from "../../core/session-slim";
import { ttsRawFromEnv } from "../../core/tts-normalize-vi";
import { defaultNotesDir } from "../modules/notes";
import { layoutFor, pickDisplay } from "../window";
import { alive, memoOriginator } from "../integrate";
import { broker, contextBySession, ctx, dnd, modOn, mods, shelf, store, usageTracker } from "./context";
import { refreshTray } from "./tray";
import { noteHidden, profileSnapshot, profileView } from "../modules/profile";
import type { ArbiterOverrides } from "../../core/profile-types";
import { fragmentOf } from "../settings-fragments";
import inboxFragment from "../settings-fragments/inbox";
import agentsFragment from "../settings-fragments/agents";
import { hub } from "./agents-hub";
import { ackKey, newsKind } from "../../core/notify-class";
import { isAcked, sessionSeenAt } from "./notice-state";
import { mergeSessionNotices } from "../../core/notice-merge";
import { createBranchCache } from "./git-branch";
import { snoozedUntil } from "./snooze-state";

/** Nhánh git theo thư mục làm việc: đọc nền, có cache; đổi thì đẩy trạng thái (không chặn tiến trình chính). */
const branches = createBranchCache({ onChange: () => pushState() });

/**
 * Tên hiển thị = TÊN PHIÊN như Claude Code/Codex hiển thị (tên bạn tự đặt bằng /rename, không thì tên tự đặt "ai-title"; Codex: thread_name),
 * thiếu (lượt đầu chưa có tên) thì tên dự án. Tên dự án luôn có ở `projectName` để giao diện hiện thành dòng phụ. Nhiều phiên CÙNG dự án đang mở (nhiều tab): phiên mở trước giữ tên gốc, phiên sau
 * thêm số thứ tự "#2", "#3" theo lúc mở (ổn định, dễ đọc hơn mã phiên). Phiên chạy nền không chiếm số thứ tự.
 */
export function views(): SessionView[] {
  const all = store.all().filter((s) => !ctx.settings.hiddenProjects.includes(s.projectName) && !/assistant-cwd/i.test(s.cwd ?? ""));
  /** Tên bạn đặt cho dự án ở Cài đặt › Agent. */
  const customName = (s: Pick<Session, "cwd" | "projectName">) => ctx.settings.projectNames[s.cwd] || ctx.settings.projectNames[s.projectName] || "";
  const nameOf = (s: Session) => s.title?.trim() || customName(s) || (s.projectName && s.projectName !== "(không rõ)" ? s.projectName : "") || (s.source === "codex" || s.agent === "codex" ? "Codex" : s.source === "desktop" ? "Claude app" : "Claude Code");
  const ordinal = new Map<string, number>();
  const byName = new Map<string, Session[]>();
  for (const s of all) if (s.state !== "ended" && !s.hidden && !isBackgroundSession(s)) { const n = nameOf(s); (byName.get(n) ?? byName.set(n, []).get(n)!).push(s); }
  for (const list of byName.values()) if (list.length > 1) [...list].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1)).forEach((s, i) => { if (i > 0) ordinal.set(s.id, i + 1); });
  return all.map(({ seen: _seen, ...s }) => {
    const n = nameOf(s as Session);
    const context = contextBySession.get(s.id);
    const seen = s.state === "waiting" && isAcked(ackKey("wait", s.id, s.waitingSince ?? s.lastEventAt));
    const seenAt = sessionSeenAt(s.id);
    const k = ordinal.get(s.id);
    // Hẹn nhắc lại (chỉ khi tin đang Cần bạn còn đúng mốc đã hẹn) và nhánh git (không áp cho phiên từ xa: cwd là của máy khác).
    const snoozed = snoozedUntil(s as Session);
    const branch = s.state !== "ended" && !s.envLabel && s.cwd ? branches.peek(s.cwd) : undefined;
    // Phiên có tên riêng thì tên dự án chỉ còn ở dòng phụ: dòng đó cũng phải theo tên bạn đặt.
    const project = customName(s);
    return { ...s, ...(project ? { projectName: project } : {}), ...(snoozed !== undefined ? { snoozedUntil: snoozed } : {}), ...(branch ? { branch } : {}), ...(context !== undefined && s.state !== "ended" ? { context } : {}), ...(seen ? { noticeSeen: true as const } : {}), ...(seenAt !== undefined ? { seenAt } : {}), displayName: k ? `${n} #${k}` : n };
  });
}

/** Bảng agent theo PHIÊN chính (subagent gộp vào phiên cha, phiên chạy nền ẩn): nguồn của mọi con số "đang chạy/cần bạn" hiển thị. */
export function agentBoard(now = Date.now(), vs: SessionView[] = views(), roster?: AgentRoster): AgentBoard {
  if (!modOn("agents")) return EMPTY_BOARD;
  return buildBoard(vs, roster ?? agentRoster(now, vs), now);
}

/** Roster agent (đếm theo đơn vị: phiên + subagent) từ phiên đang hiển thị và yêu cầu quyền đang chờ. Dùng chung cho hoạt động, `data.roster` và khay. */
export function agentRoster(now = Date.now(), vs: SessionView[] = views()): AgentRoster {
  if (!modOn("agents")) return buildRoster([], [], now);
  const perms = ctx.settings.approveFromIsland ? broker.list() : [];
  return buildRoster(vs.filter((s) => !s.hidden), perms, now);
}

/**
 * Module Agent đẩy hoạt động theo bảng ưu tiên: chờ=4 (mỗi phiên), cần bạn=3 (gộp, gồm cả subagent), xong=2, đang chạy=1.
 * `running.count` = số AGENT đang chạy (gồm subagent), không phải số phiên; `data.roster` chứa bảng điểm danh đầy đủ.
 */
export function agentActivities(all: SessionView[] = views(), roster?: AgentRoster): Activity[] {
  if (!modOn("agents")) return [];
  const out: Activity[] = [];
  const vs = all.filter((s) => !s.hidden);
  roster ??= agentRoster(Date.now(), all);
  const board = agentBoard(Date.now(), all, roster);
  // Phiên chạy nền (claude -p / codex exec do agent khác sinh ra) không bật thông báo riêng: chỉ yêu cầu quyền của nó (thẻ duyệt) còn hiện.
  const shown = new Set(board.items.map((i) => i.sessionId));
  // Agent chính đã Stop mà subagent hoặc việc nền còn chạy (hook thật bắn Stop nhiều lần): chưa phải "xong", đừng báo (câu hỏi/lỗi thì báo).
  const holding = sessionsAwaitingChildren(roster);
  const notifyOnDone = fragmentOf(ctx.settings, agentsFragment).notify.onDone;
  for (const s of vs) {
    if (!shown.has(s.id)) continue;
    // CHẶN chờ người (quyền/câu hỏi/kế hoạch): luôn hiện; nhấp vào chỉ đánh dấu "đã xem" (data.seen), vẫn còn chờ cho tới khi bạn quyết định.
    // Đã hẹn "nhắc lại sau N phút": tạm không bung thẻ/chuông cho tin này. Hết hạn (hoặc có tin mới, mốc khác) là hiện lại; phiên vẫn Cần bạn trong bảng/viên thuốc.
    if (s.state === "waiting" && s.snoozedUntil === undefined) {
      const k = ackKey("wait", s.id, s.waitingSince ?? s.lastEventAt);
      // createdAt = lúc BẮT ĐẦU chờ (không phải động tĩnh mới nhất): thẻ chính là phiên chờ lâu nhất và không nhảy (audit B4, core/arbiter.ts).
      out.push({ moduleId: "agents", key: `wait:${s.id}`, priority: 4, persistent: true, createdAt: s.waitingSince ?? s.lastEventAt, summary: { icon: "needs", text: s.displayName, sub: s.waitingMessage, tone: "wait" }, data: { sessionId: s.id, source: s.source, ackKey: k, ...(isAcked(k) ? { seen: true } : {}) } });
    }
    if (s.state === "done" && s.doneAt && !holdsDone(s, holding)) {
      const kind = newsKind(s, notifyOnDone);
      // CẦN LÀM TIẾP: agent dừng mà đang hỏi/đề nghị bước tiếp (hoặc lượt lỗi). Hiện kèm câu trích; nhấp = đã đọc (popup đóng).
      if (kind === "ask") {
        const k = ackKey("ask", s.id, s.doneAt);
        if (!isAcked(k) && s.snoozedUntil === undefined) out.push({ moduleId: "agents", key: `ask:${s.id}`, priority: 2, persistent: false, createdAt: s.doneAt, expiresAt: s.doneAt + Math.max(ctx.settings.collapseSec * 1000, 15_000) + 500, summary: { icon: "needs", text: s.displayName, sub: s.followUp?.excerpt ?? s.failure?.message, tone: "wait" }, data: { sessionId: s.id, source: s.source, ackKey: k, ask: true } });
      } else if (kind === "done") {
        // THÔNG TIN: chạy xong không cần bạn. Mặc định KHÔNG popup/âm thanh (chỉ bật khi người dùng chọn "Báo cả khi agent chạy xong").
        const k = ackKey("done", s.id, s.doneAt);
        if (!isAcked(k)) out.push({ moduleId: "agents", key: `done:${s.id}`, priority: 2, persistent: false, createdAt: s.doneAt, expiresAt: s.doneAt + ctx.settings.collapseSec * 1000 + 500, summary: { icon: "check", text: s.displayName, sub: s.taskTitle, tone: "done" }, data: { sessionId: s.id, source: s.source, ackKey: k } });
      }
    }
  }
  out.push(...boardActivities(board, roster));
  // Nhiều phiên cùng xong/hỏi trong một lúc: MỘT thẻ có số đếm thay vì mỗi phiên một thẻ nối đuôi (G2).
  return mergeSessionNotices(out, ctx.settings.language === "en" ? "en" : "vi");
}

/** Người trong danh sách VIP của hộp thư luôn được qua hồ sơ yên lặng (hoạt động nào mang `person` trùng). */
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase().trim();
function arbOverrides(): ArbiterOverrides {
  const vips = fragmentOf(ctx.settings, inboxFragment).vipNames;
  return { allow: vips.map((v) => ({ kind: "person" as const, value: fold(v) })), deny: [] };
}

/** Hoạt động của ảnh chụp gần nhất: lịch đánh thức dùng lại thay vì dựng lại cả danh sách phiên lần thứ hai. */
let lastActivities: { at: number; list: ReturnType<typeof agentActivities> } | undefined;

const takeActivities = () => { const l = lastActivities?.list; lastActivities = undefined; return l; };

/** Báo cho index.ts khi có/hết việc mức 4 mà trọng tài ĐANG cho hiện (đã qua DND/hồ sơ): để "ẩn khi toàn màn hình" không che thẻ xin quyền (B1). */
export const urgentTap: { set?: (urgent: boolean) => void } = {};

export function snapshot(): Snapshot {
  const { settings, glassPreview } = ctx;
  const { host, assistantMod, ttsMod } = mods;
  const d = pickDisplay(settings);
  const now = Date.now();
  // Một lần dựng danh sách phiên cho cả ảnh chụp (trước đây views() chạy 3 lần mỗi lần đẩy trạng thái).
  const allViews = modOn("agents") ? views() : [];
  const roster = modOn("agents") ? agentRoster(now, allViews) : undefined;
  // Thông báo thoáng qua (không giữ lại, dưới mức "chờ") mà người dùng đã nhấp = đã đọc: không hiện lại. Thông báo giữ lại/khẩn không bao giờ bị ẩn bằng cách này.
  const activities = [...agentActivities(allViews, roster), ...host.allActivities()].filter((a) => a.persistent || a.priority >= 4 || !isAcked(`${a.moduleId}:${a.key}:${a.createdAt}`));
  lastActivities = { at: now, list: activities };
  // M4: hồ sơ ngữ cảnh. Không có hồ sơ (module tắt hoặc người dùng tắt) → trọng tài chạy đúng như trước.
  const pv = modOn("profile") ? profileView() : undefined;
  const arb = arbitrate({ activities, now, dnd: dnd(), manual: ctx.manualOpen, noticeMs: settings.collapseSec * 1000, dndOwners: host.dndOwners(), ...(pv ? { profile: pv, overrides: arbOverrides() } : {}) });
  urgentTap.set?.(arb.primary !== undefined && arb.primary.priority >= 4);
  if (pv) noteHidden("hidden" in arb ? arb.hidden.filter((h) => h.toInbox).length : 0);
  const profile = pv ? profileSnapshot() : undefined;
  return {
    sessions: slimSessions(allViews, { pinned: fragmentOf(ctx.settings, agentsFragment).sessions.pinned }),
    permissions: settings.approveFromIsland && modOn("agents") ? broker.list() : [],
    settings: {
      sound: settings.sound, collapseSec: settings.collapseSec, dnd: dnd(), dndUntil: settings.dndUntil, approveFromIsland: settings.approveFromIsland,
      language: settings.language, accent: settings.accent, modules: settings.modules, privacy: settings.privacyMode || host.privacyRequested(),
      assistantHotkey: settings.assistantHotkey, hasApiKey: assistantMod.hasKey(), notesDir: settings.notesDir || defaultNotesDir(),
      focusMinutes: settings.focusMinutes, breakMinutes: settings.breakMinutes,
      onboarded: settings.onboarded, theme: settings.theme, assistantProvider: settings.assistantProvider, voiceLang: settings.voiceLang, voiceHotkey: settings.voiceHotkey, speak: settings.speak, ttsReady: ttsMod.status().ready, ttsRaw: ttsRawFromEnv(process.env), assistantWeb: settings.assistantWeb, bargeIn: settings.bargeIn,
      openOnHover: settings.openOnHover, passThrough: settings.passThrough, motion: settings.motion, tabOrder: settings.tabOrder, hiddenTabs: settings.hiddenTabs, pinnedTabs: settings.pinnedTabs,
      glass: settings.glass, glassBlur: glassPreview.glassBlur ?? settings.glassBlur, glassTint: glassPreview.glassTint ?? settings.glassTint, glassShine: glassPreview.glassShine ?? settings.glassShine, artTint: settings.artTint,
      // Cài đặt theo tính năng (settings.features.<ns>) cho tab island đọc trực tiếp.
      features: settings.features as Record<string, Record<string, unknown>>,
    },
    layout: layoutFor(d, settings),
    arb, ...(profile ? { profile } : {}), usage: modOn("agents") ? usageTracker.list() : [], shelf: shelf.list(), moduleInfo: host.status(), data: { ...host.dataAll(), ...(roster ? { roster } : {}) }, now,
  };
}

/** Mốc yêu cầu đầu tiên đang chờ gửi (0 = không có). Chống đói: bão sự kiện liên tục không được trì hoãn snapshot mãi. */
let pendingSince = 0;
const MAX_PUSH_WAIT_MS = 200;

export function pushState() {
  const t = Date.now();
  if (pendingSince && t - pendingSince >= MAX_PUSH_WAIT_MS) { refreshTray(); return; } // timer đang chờ sẽ gửi ngay trong ≤ 30 ms
  if (!pendingSince) pendingSince = t;
  clearTimeout(ctx.sendTimer);
  ctx.sendTimer = setTimeout(() => {
    pendingSince = 0;
    lastActivities = undefined;
    if (alive(ctx.island)) ctx.island.webContents.send("state", snapshot());
    // Khay hệ thống cập nhật một lần cho mỗi đợt gộp (trước đây chạy đồng bộ ở mỗi sự kiện, mỗi lần dựng lại danh sách phiên).
    refreshTray();
    // Đặt lịch tính lại khi có hoạt động sắp hết hạn / hết bung ngắn.
    clearTimeout(ctx.wakeTimer);
    const acts = takeActivities() ?? [...agentActivities(), ...mods.host.allActivities()];
    const w = nextWake(acts, Date.now(), ctx.settings.collapseSec * 1000);
    if (w) ctx.wakeTimer = setTimeout(pushState, Math.max(50, w - Date.now() + 30));
  }, 30);
}

export const codexOriginator = memoOriginator((p) => readOriginator(p));
/** Cổng tự bật chức năng Agent (app/agents-auto.ts gắn lúc boot; tách ra để snapshot không phụ thuộc settings-apply). */
export const agentsGate: { autoEnable?: (env: HookEnvelope) => void } = {};
/** Điểm nghe sau khi một sự kiện agent đã vào kho phiên (notices.ts gắn vào để gỡ thẻ quyền đã được trả lời ở terminal). */
export const applied: { onEvent?: (ev: AgentEvent) => void } = {};
/**
 * Áp dụng một phong bì hook. `remote` chỉ có khi máy chủ đã xác thực token riêng của môi trường từ xa: nhãn môi trường
 * LUÔN lấy từ đó (không bao giờ từ phong bì, vì spool cục bộ có thể chứa `envId` tự khai).
 */
export function applyEnvelope(env: HookEnvelope, remote?: RemoteEnv) {
  // Chức năng Agent đang ẩn (cài mới): phiên Claude/Codex THẬT đầu tiên tự bật nó (một lần; tắt tay thì không tự bật lại) rồi xử lý tiếp phong bì này.
  if (!modOn("agents")) agentsGate.autoEnable?.(env);
  if (!modOn("agents")) return;
  // Cờ theo agent (Cài đặt › Agent): claude/codex bật sẵn, agent khác mặc định tắt. Id lạ → normalizeEnvelope trả null.
  const id = env.agent ?? "claude";
  const flags = fragmentOf(ctx.settings, agentsFragment).adapters as Record<string, boolean>;
  if (flags[id] === false) return;
  // Codex: nhãn nguồn (CLI / VS Code / exec), tóm tắt lệnh và lỗi công cụ theo đúng định dạng của Codex.
  const ev = normalizeEnvelope(env, { storePrompt: ctx.settings.storePrompt, resolveOriginator: codexOriginator });
  if (!ev) return;
  if (remote) ev.envLabel = remote.label;
  const prev = ev.type === "turn_stop" ? store.get(ev.sessionId) : undefined;
  store.apply(ev);
  if (ev.type === "turn_stop") { const next = store.get(ev.sessionId); if (next) hub.agentx?.onTurnStop(next, ev, prev); }
  try { applied.onEvent?.(ev); } catch { /* thông báo lỗi không được làm hỏng đường nhận sự kiện */ }
}
