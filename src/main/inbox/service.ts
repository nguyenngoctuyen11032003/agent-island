import { isCorruptError } from "./sqlite";
import { vipMatch } from "../../core/notif-rules";
import { aumidOfRoutes, showsAppName, SELF_NAME, agentPlaceOfRoutes, builtinIconKey, isSelfToast, siteOfRoutes } from "../../core/app-identity";
import { isBareDomain, siteName, siteOfHost } from "../../core/web-sites";
import { decide, explain, ShowWindow, toDecideItem, type DecideContext, type DecideRules, type MuteEntry } from "../../core/inbox-decide";
import { buildDigest, type DigestItem } from "../../core/inbox-digest";
import { initialHealth, localDay, reduceHealth, toHealthView, type HealthState } from "../../core/inbox-health";
import { healthSourceLabel, localSourceLabel, type Lang } from "../../core/inbox-labels";
import { logicalSourceOf, normalize, sourceLabel, type KeyedHash, type NormalizedItem } from "../../core/inbox-normalize";
import { initRemind, policyFrom, remindStep } from "../../core/inbox-remind";
import type {
  InboxCounts, InboxDigest, InboxExplain, InboxHealthView, InboxListResult, InboxMarkAction, InboxOtpView, InboxQuery, InboxSelfTestResult, InboxSettings, InboxView,
} from "../../core/inbox-ipc";
import { OTP_TTL_DEFAULT_MIN, OTP_TTL_MAX_MIN } from "../../core/m10-types";
import type { Decision, DeepLink, HealthReason, InboxItem, RawInboxItem } from "../../core/inbox-types";
import type { Source, SourceContext, WakeReason } from "./source";
import type { IngestInput, InboxStore, StoredItem } from "./store";

/**
 * Dịch vụ hộp thư (M2): ghép lõi thuần (normalize, decide, remind, digest, health) với kho (InboxStore) và các nguồn.
 * Thứ tự bất biến: nhập vào kho TRƯỚC (ghi trước, hiển thị sau), rồi mới quyết định hiển thị. Không import electron:
 * mọi thứ phụ thuộc hệ điều hành đi vào qua ServiceDeps để test được.
 */
export interface QuietContext { dnd: boolean; dndOwners: string[]; quietProfile?: boolean; locked: boolean; screenShare: boolean; fullscreen: boolean }

export interface ServiceDeps {
  /** Chế độ riêng tư đang bật (người dùng bật, hoặc mic/camera đang dùng). */
  privacy?(): boolean;
  /** Kho hỏng vừa được để sang một bên và dựng lại (store.orphanedTo có đường dẫn bản cũ). */
  onRebuilt?(): void;
  store: InboxStore;
  sources: Source[];
  settings(): InboxSettings;
  saveSettings(patch: Partial<InboxSettings>): InboxSettings;
  now?: () => number;
  rand?: () => number;
  keyedHash?: KeyedHash;
  log(msg: string): void;
  /** Ngữ cảnh hiện tại để quyết định (DND, họp, khóa máy…). */
  context(): QuietContext;
  /** Số đếm đổi: setData cho viên thuốc + phát inbox:changed. `latestIconKey`: icon của tin chưa đọc mới nhất. */
  onChanged(counts: InboxCounts, topPriority: number, latestIconKey?: string): void;
  /** Nhắc lại tin khẩn chưa xử lý: hiện lên island (nút "Mở" dẫn tới hộp thư). */
  remind(view: InboxView): void;
  /** Mở app gốc của tin (aumid/uri đã kiểm). */
  openLink(link: DeepLink): boolean;
  /** Mục của agent: đưa cửa sổ của PHIÊN lên trước. false = phiên không còn. */
  openAgent?(sessionId: string): boolean;
  /** Mở trang sửa nhanh (ms-settings: hoặc https:). */
  openFix(uri: string): void;
  /** M10: `PrivSettings.otpTtlMin` (phút; mặc định 5, tối đa 30). Mã OTP tự xóa khỏi RAM sau ngần này. */
  otpTtlMin?(): number;
  /** M10: `PrivSettings.maskOnShare` (mặc định true): che mã khi đang chia sẻ màn hình. */
  maskOnShare?(): boolean;
  /**
   * M10: chép văn bản (mã) vào clipboard THEO CÁCH RIÊNG TƯ (không vào lịch sử clipboard của island, tự xóa sau một lúc nếu clipboard
   * vẫn là mã đó). Thiếu → không chép được (copyCode trả false). Dịch vụ không bao giờ ghi/log nội dung này.
   */
  copyText?(text: string): boolean;
  /** Ngôn ngữ giao diện hiện tại (nhãn nguồn, hậu tố nhắc). Thiếu → vi. */
  lang?(): Lang;
  /** Khóa icon + tên thật (nếu đã biết) của app theo AUMID. Thiếu → không icon, nhãn như cũ. */
  appIdentity?(aumid: string): { iconKey: string; name?: string } | undefined;
  /** Khóa icon của một trang web (icon Edge đã lưu hoặc ô hình tự vẽ). */
  siteIcon?(host: string): string | undefined;
}

const FIX_URI: Partial<Record<HealthReason, string>> = {
  "permission-revoked": "ms-settings:privacy-notifications",
  "app-notifications-off": "ms-settings:notifications",
};
const MIN = 60_000;
/** Khoảng im lặng của bộ quan sát (không có tick/tin) dài hơn mức này = máy đã ngủ/treo: không biết yên lặng bắt đầu lúc nào. */
const OBSERVE_GAP_MS = 3 * MIN;
/** Trần số lời nhắc lại bắn lên island trong MỘT phút trượt (tick() còn được gọi thêm khi dậy/mở khóa/có mạng); phần còn lại để nhịp sau, không mất. */
export const MAX_REMINDS_PER_MIN = 3;
const DIGEST_PAGE = 500;

export function createInboxService(d: ServiceDeps) {
  const now = d.now ?? Date.now;
  const lang = (): Lang => (d.lang?.() === "en" ? "en" : "vi");
  const rand = d.rand ?? Math.random;
  const store = d.store;
  const showWindow = new ShowWindow();
  const health = new Map<string, HealthState>();
  const srcById = new Map(d.sources.map((s) => [s.id, s]));
  let started = false;
  let lastTickAt = now();
  let wasQuiet = false;
  let quietSince = 0;
  let lastObservedAt = now();
  const remindFired: number[] = [];
  let digestWindow: { since: number; until: number } | undefined;
  const digestShown = new Set<string>();

  const settings = () => d.settings();
  const rules = (): DecideRules => ({ rules: [], vipNames: settings().vipNames, keywords: settings().keywords });
  const day = (at = now()) => localDay(at);
  const otpTtlMs = () => {
    const m = d.otpTtlMin?.();
    const min = typeof m === "number" && Number.isFinite(m) ? Math.min(OTP_TTL_MAX_MIN, Math.max(1, Math.floor(m))) : OTP_TTL_DEFAULT_MIN;
    return min * MIN;
  };
  /** Che mã khi đang chia sẻ màn hình (và người dùng không tắt `maskOnShare`). */
  const maskNow = () => (d.maskOnShare?.() ?? true) && d.context().screenShare;
  const discreet = () => !!d.privacy?.() || d.context().screenShare;
  let wasDiscreet = false;

  // ------------------------------------------------------------------ sức khỏe nguồn
  const healthOf = (s: Source): HealthState => {
    let h = health.get(s.id);
    if (!h) { h = { health: initialHealth(s.id, s.health().connectionMode, s.reliability, day()), startedAt: now() }; health.set(s.id, h); }
    return h;
  };
  const healthEvent = (s: Source, e: Parameters<typeof reduceHealth>[1]) => {
    const prev = healthOf(s).health;
    const next = reduceHealth(healthOf(s), e, s.backoff, rand);
    health.set(s.id, next);
    try { const { counters: _c, sourceId: _id, ...rest } = next.health; store.saveHealth(s.id, rest); } catch (err) { d.log(`ghi sức khỏe nguồn lỗi: ${(err as Error).message}`); }
    // Trạng thái/lý do ĐỔI ⇒ báo giao diện ngay (inbox:changed → renderer hỏi lại inbox:health) thay vì chờ vòng hỏi 60 s;
    // lỗi lặp y hệt (cùng trạng thái, cùng lý do) không báo lại để khỏi làm phiền.
    if (next.health.status !== prev.status || next.health.reason !== prev.reason) changed();
  };

  // ------------------------------------------------------------------ hiển thị
  const labelOf = (logical: string) => { const l = localSourceLabel(logical, sourceLabel(logical), lang()); return logical.startsWith("app:") && !/^\S+\.[a-z]{2,}$/.test(l) ? l.replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase()) : l; };
  /** Icon và tên hiển thị của app gửi toast. Chỉ để HIỂN THỊ: logicalSource (gộp trùng, tắt tiếng) không đổi. */
  // `ambient`: bề mặt tự hiện (thẻ nhắc, viên thuốc). Riêng tư / đang chia sẻ màn hình thì miền và icon của trang NGOÀI bảng
  // có thể nhạy cảm: hiện trình duyệt thay cho trang (như thẻ thông báo). Danh sách hộp thư tự làm mờ miền.
  const appOf = (it: StoredItem, ambient = false): { iconKey?: string; name?: string; scope?: boolean } => {
    // Mục của agent: icon và tên nơi đang chạy (VS Code / app Claude / terminal). Tắt tiếng vẫn theo "Agent".
    const place = it.logicalSource === "agent" ? agentPlaceOfRoutes(it.route, it.routes) : undefined;
    if (place) return { iconKey: builtinIconKey(place), name: place === "codex" ? "Codex" : place === "vscode" ? "VS Code" : place === "cli" ? "Terminal" : lang() === "en" ? "Claude app" : "App Claude", scope: true };
    const aumid = aumidOfRoutes(it.route, it.routes);
    // Thông báo của chính app (mọi đường toast, kể cả khi Windows không cho AUMID): logo của app.
    const toast = [it.route, ...(it.routes ?? [])].some((r) => r === "windows-toast" || r.startsWith("windows-toast|"));
    if (toast && isSelfToast(aumid, it.title)) return { iconKey: builtinIconKey("island"), name: SELF_NAME, scope: true };
    // Thông báo của một trang web: tên và icon của trang; tắt tiếng vẫn theo "Trình duyệt".
    const site = siteOfRoutes(it.route, it.routes);
    if (site && ambient && discreet() && !siteOfHost(site)) {
      const browser = aumid ? d.appIdentity?.(aumid) : undefined;
      const name = browser?.name && !isBareDomain(browser.name) ? browser.name : labelOf(it.logicalSource);
      return { ...(browser ? { iconKey: browser.iconKey } : {}), name, scope: true };
    }
    if (site) { const iconKey = d.siteIcon?.(site); return { ...(iconKey ? { iconKey } : {}), name: siteName(site), scope: true }; }
    const app = aumid ? d.appIdentity?.(aumid) : undefined;
    if (!aumid || !app) return {};
    return { iconKey: app.iconKey, ...(app.name && showsAppName(it.logicalSource, aumid) ? { name: app.name } : {}) };
  };
  /**
   * Chữ thô của tin NHẠY CẢM, chỉ để chính chủ máy xem (settings.showSensitive). RAM thuần: không ghi kho/đĩa/log, không vào AI,
   * giới hạn PLAIN_MAX tin mới nhất, mất khi tắt app hoặc xóa hộp thư. Đang che chia sẻ màn hình thì không đưa ra giao diện.
   */
  const PLAIN_MAX = 500;
  const plain = new Map<string, { title: string; preview: string; sender?: string; conversation?: string }>();
  const keepPlain = (id: string, raw: RawInboxItem) => {
    const title = (raw.title ?? "").trim(), preview = (raw.body ?? "").trim();
    plain.delete(id);
    plain.set(id, {
      title: title.slice(0, 300), preview: preview.slice(0, 1500),
      ...(raw.senderName?.trim() ? { sender: raw.senderName.trim().slice(0, 120) } : {}),
      ...(raw.conversationTitle?.trim() ? { conversation: raw.conversationTitle.trim().slice(0, 160) } : {}),
    });
    while (plain.size > PLAIN_MAX) { const k = plain.keys().next().value; if (k === undefined) break; plain.delete(k); }
  };
  const toView = (it: StoredItem, ambient = false): InboxView => {
    const sensitive = it.sensitivity !== "none";
    if (plain.size > 0 && !settings().showSensitive) plain.clear(); // người dùng tắt: không để chữ thô nằm lại trong RAM
    const shown = sensitive && settings().showSensitive && !maskNow() && !d.context().locked ? plain.get(it.id) : undefined;
    const at = now();
    const app = appOf(it, ambient);
    const v: InboxView = {
      id: it.id, kind: it.kind, logicalSource: it.logicalSource, sourceLabel: app.name ?? labelOf(it.logicalSource),
      ...(app.iconKey ? { iconKey: app.iconKey } : {}),
      ...(app.name && (app.scope || it.logicalSource === "browser") ? { muteScope: labelOf(it.logicalSource) } : {}),
      vip: !!it.sender?.vip, title: sensitive ? shown?.title ?? "" : it.title, preview: sensitive ? shown?.preview ?? "" : it.preview, sensitive,
      ...(shown ? { revealed: true } : {}),
      receivedAt: it.receivedAt, priority: it.priority, state: it.snoozedUntil !== undefined && it.snoozedUntil > at ? "snoozed" : it.state,
      silenced: it.silenced || it.decision.verdict === "silent", reliability: it.reliability,
      actions: it.actions.filter((a) => a !== "reply" || it.channels.some((c) => c === "api" || c === "imap")),
    };
    if (it.conversationId) v.conversationId = it.conversationId;
    if (it.conversationTitle) v.conversationTitle = it.conversationTitle;
    else if (shown?.conversation) v.conversationTitle = shown.conversation;
    if (!sensitive && it.sender?.name) v.senderName = it.sender.name;
    else if (shown?.sender) v.senderName = shown.sender;
    if (it.snoozedUntil !== undefined) v.snoozedUntil = it.snoozedUntil;
    // OTP còn hạn: chỉ nơi gửi + hạn (KHÔNG có mã). Chỉ tin sensitivity="otp" mới tra RAM (không tốn truy vấn cho tin thường).
    if (it.sensitivity === "otp") { const o = store.otpInfo(it.id); if (o) v.otp = { ...(o.issuer ? { issuer: o.issuer } : {}), expiresAt: o.until }; }
    return v;
  };
  const topPriority = (c: InboxCounts) => (c.urgentUnread > 0 ? 3 : c.unread > 0 ? 1 : 0);
  const latestIconKey = (c: InboxCounts): string | undefined => { const it = c.unread > 0 ? store.newestUnread() : undefined; return it ? appOf(it, true).iconKey : undefined; };
  const changed = () => { try { const c = store.counts(); d.onChanged(c, topPriority(c), latestIconKey(c)); } catch (e) { d.log(`đếm hộp thư lỗi: ${(e as Error).message}`); } };

  // ------------------------------------------------------------------ nhập và quyết định
  const isQuiet = (q: QuietContext) => q.dnd || !!q.quietProfile || q.locked || q.screenShare || q.fullscreen;
  /** Theo dõi hồ sơ yên lặng; gọi cả khi có tin (để mốc bắt đầu không bị lệch tới lần tick kế) lẫn mỗi phút. */
  const observeQuiet = (at: number) => {
    const quiet = isQuiet(d.context());
    // Máy vừa ngủ/treo (lần quan sát trước quá xa): yên lặng có thể đã bắt đầu NGAY SAU lần quan sát cuối còn "không yên lặng"
    // (khóa máy rồi ngủ trong chưa tới một phút thì chưa có tick nào thấy). Lấy mốc đó để tin đến đêm qua không rơi khỏi "Bạn đã bỏ lỡ".
    if (quiet && !wasQuiet) quietSince = at - lastObservedAt > OBSERVE_GAP_MS ? lastObservedAt : at;
    if (!quiet && wasQuiet) digestWindow = { since: quietSince, until: at };
    wasQuiet = quiet;
    lastObservedAt = at;
  };
  /** Tắt tiếng theo cuộc trò chuyện nằm ở bảng conversations (không phải mutes): đưa vào ngữ cảnh để tin mới của cuộc đó bị "silent". */
  const conversationMutes = (convId: string | undefined, at: number): MuteEntry[] => {
    if (!convId) return [];
    const c = store.conversation(convId);
    if (!c) return [];
    if (c.mutedForever) return [{ scope: "conversation", target: convId }];
    return c.mutedUntil !== undefined && c.mutedUntil > at ? [{ scope: "conversation", target: convId, until: c.mutedUntil }] : [];
  };
  const decideContext = (n: NormalizedItem, vipSeen: number, storedConvId?: string): DecideContext => {
    const q = d.context(), at = now();
    observeQuiet(at);
    return {
      at, dnd: q.dnd, dndOwners: q.dndOwners, locked: q.locked, screenShare: q.screenShare, fullscreen: q.fullscreen,
      ...(q.quietProfile !== undefined ? { quietProfile: q.quietProfile } : {}),
      storm: showWindow.counts(n.sourceId, n.conversation?.id, at),
      recentFromSender2m: vipSeen,
      mutes: [...store.activeMutes(at).map((m) => ({ scope: m.scope === "source" ? "source" : m.scope, target: m.target, ...(m.until !== undefined ? { until: m.until } : {}) })), ...conversationMutes(storedConvId, at)],
      rulesVersion: 1, builtinRulesVersion: 1,
    } as DecideContext;
  };

  const decideAndRecord = (n: NormalizedItem, itemId: string, vip: boolean, reliability: Source["reliability"], recent: number): Decision => {
    // conversationId của KHO (băm có khóa) khác id chuẩn hóa trong n: dùng bản của kho để khớp mute theo cuộc trò chuyện.
    const storedConv = store.get(itemId)?.conversationId;
    const ctx = decideContext(n, recent, storedConv);
    const item = toDecideItem(n, { id: itemId, vip, reliability, ...(storedConv ? { conversationId: storedConv } : {}) });
    const dec = decide(item, ctx, rules());
    const { seq: _s, ...rest } = dec;
    const stored = store.recordDecision(itemId, rest);
    if (dec.verdict === "show") showWindow.record(n.sourceId, n.conversation?.id, ctx.at);
    return stored;
  };

  const isVip = (name: string | undefined) => {
    if (!name) return false;
    // Khớp theo cụm từ trọn vẹn như vipMatch (lõi quyết định): "An" không làm "Joanna" thành ưu tiên, mục 1 ký tự bị bỏ qua.
    return vipMatch(settings().vipNames, { app: "", title: name }) !== undefined;
  };

  const toIngest = (n: NormalizedItem, raw: RawInboxItem, src: Source, secret?: { code: string; until: number; issuer?: string }): IngestInput => {
    const sensitive = n.sensitivity !== "none";
    const input: IngestInput = {
      sourceId: n.sourceId, channel: n.channel, reliability: src.reliability, logicalSource: n.logicalSource,
      kind: n.kind, receivedAt: n.receivedAt,
      matchText: sensitive ? n.textNorm : `${raw.title ?? ""} ${raw.body ?? ""}`,
      title: n.title, preview: n.preview, deepLink: n.deepLink,
      actions: ["open", "mark-read", "snooze", ...(n.conversation ? (["mute-conversation"] as const) : []), ...(secret ? (["copy-code"] as const) : [])],
      priority: n.hintPriority ?? 1, sensitivity: n.sensitivity, aiEligible: n.aiEligible, alreadyReadAtSource: n.alreadyReadAtSource,
    };
    // Giữ cả phần "|web=<trang>" (normalize chỉ bỏ nó khỏi n.aumid).
    if (raw.routeHint?.trim()) input.routeHint = raw.routeHint.trim();
    if (src.accountId) input.accountId = src.accountId;
    if (n.externalId) input.externalId = n.externalId;
    if (n.sourceTs !== undefined) input.sourceTs = n.sourceTs;
    if (n.sender && n.sender.name) input.sender = { name: n.sender.name, ...(n.sender.handle ? { handle: n.sender.handle } : {}), vip: isVip(n.sender.name) };
    if (n.conversation) input.conversation = { key: n.conversation.externalKey, kind: n.conversation.kind, keyQuality: n.conversation.keyQuality, ...(n.conversation.title ? { title: n.conversation.title } : {}) };
    if (secret) { input.otpCode = secret.code; if (secret.issuer) input.otpIssuer = secret.issuer; input.sensitiveUntil = secret.until; } else if (n.sensitiveUntil !== undefined) input.sensitiveUntil = n.sensitiveUntil;
    return input;
  };

  const ingestOne = (raw: RawInboxItem, src: Source): { ack: { durable: boolean; outcome: "stored" | "merged" | "replayed" | "rejected"; itemId?: string }; stored?: boolean } => {
    const at = now();
    const res = normalize(raw, { now: at, ...(d.keyedHash ? { keyedHash: d.keyedHash } : {}), sensitiveKeywords: settings().sensitiveKeywords, codeTtlMs: otpTtlMs() });
    if (!res.ok) { store.countRejected(raw.sourceId || src.id, res.code); return { ack: { durable: false, outcome: "rejected" } }; }
    const n = res.item;
    const r = store.ingest(toIngest(n, raw, src, res.secret));
    if (r.outcome === "rejected" || !r.itemId) return { ack: { durable: r.durable, outcome: "rejected" } };
    const ack = { durable: r.durable, outcome: r.outcome, itemId: r.itemId };
    if (n.sensitivity !== "none" && settings().showSensitive && r.outcome !== "merged") keepPlain(r.itemId, raw);
    if (r.outcome === "stored") {
      try {
        const vip = isVip(n.sender?.name);
        const dec = decideAndRecord(n, r.itemId, vip, src.reliability, 0);
        const it = store.get(r.itemId);
        if (it) {
          const rem = initRemind({ priority: dec.priority, kind: it.kind, state: it.state, silenced: dec.verdict === "silent", verdict: dec.verdict, receivedAt: n.receivedAt, remind: { count: 0 } }, policyFrom(settings().remindMinutes));
          if (rem.nextAt !== undefined) store.setRemind(r.itemId, rem);
        }
      } catch (e) {
        // Đã ghi vào kho (verdict "pending"): reconcile ở lần khởi động sau sẽ quyết định lại. Không mất tin.
        d.log(`quyết định hiển thị lỗi (tin đã lưu): ${(e as Error).message}`);
      }
    }
    changed();
    return { ack, stored: r.outcome === "stored" };
  };

  // ------------------------------------------------------------------ nguồn
  const contextFor = (s: Source, ctl: AbortController): SourceContext => ({
    sourceId: s.id,
    now,
    get cursor() { return store.cursor(s.id); },
    signal: ctl.signal,
    emit: async (raw) => {
      if (ctl.signal.aborted) return { durable: false, outcome: "rejected" as const };
      try { const { ack } = ingestOne(raw, s); if (ack.outcome === "stored" || ack.outcome === "merged") healthEvent(s, { type: "data", at: now() }); return ack; }
      catch (e) { return storeFailed(s, e); }
    },
    emitBatch: async (raws, opts) => {
      if (ctl.signal.aborted) return raws.map(() => ({ durable: false, outcome: "rejected" as const }));
      const acks = raws.map((r) => { try { return ingestOne(r, s).ack; } catch (e) { return storeFailed(s, e); } });
      if (opts?.cursor !== undefined) { try { store.ingestBatch(s.id, [], { cursor: opts.cursor }); } catch (e) { d.log(`ghi con trỏ lỗi: ${(e as Error).message}`); } }
      healthEvent(s, { type: "data", at: now() });
      return acks;
    },
    markReadAtSource: async (ids) => { try { store.markReadAtSource(s.id, ids); changed(); } catch (e) { d.log(`đánh dấu đã đọc lỗi: ${(e as Error).message}`); } },
    reportHealth: (h) => {
      const at = now();
      if (h.status === "ok") healthEvent(s, { type: "success", at });
      else if (h.status === "disabled") healthEvent(s, { type: "disable", at });
      else if (h.reason) healthEvent(s, { type: "failure", at, reason: h.reason, ...(h.detail ? { detail: h.detail } : {}), ...(h.nextRetryAt !== undefined && h.nextRetryAt > at ? { retryAfterMs: h.nextRetryAt - at } : {}) });
    },
    touchSuccess: () => healthEvent(s, { type: "success", at: now() }),
    log: (m) => d.log(`[${s.id}] ${m}`),
  });
  const controllers = new Map<string, AbortController>();
  /** Nguồn vừa gặp lỗi GHI vào kho: nhịp tick kế tiếp gọi catchUp cho tới khi ghi được (tin không rơi mất âm thầm). */
  const retryCatchUp = new Set<string>();
  let repairing: Promise<void> | undefined;
  /** DB hỏng: sửa một lần rồi báo giao diện. Lỗi giữa chừng thì lần ghi hỏng kế tiếp thử lại. */
  const repairStore = (): Promise<void> => (repairing ??= (async () => {
    try {
      d.log(`kho hộp thư hỏng: ${(await store.repair()) === "reindexed" ? "đã dựng lại chỉ mục, không mất tin" : "đã để bản cũ sang một bên và dựng kho mới"}`);
      if (store.orphanedTo) d.onRebuilt?.();
      changed();
    } catch (e) { d.log(`sửa kho hộp thư lỗi: ${(e as Error).message}`); }
  })().finally(() => { repairing = undefined; }));
  const storeFailed = (s: Source, e: unknown) => {
    retryCatchUp.add(s.id);
    if (isCorruptError(e)) void repairStore();
    d.log(`nhập tin lỗi (${s.id}): ${(e as Error).message}`);
    healthEvent(s, { type: "failure", at: now(), reason: "unknown", detail: "Không ghi được vào hộp thư, đang thử lại" });
    return { durable: false, outcome: "rejected" as const, transient: true as const };
  };

  const startSource = async (s: Source) => {
    const ctl = new AbortController();
    controllers.set(s.id, ctl);
    healthEvent(s, { type: "start", at: now() });
    try { await s.start(contextFor(s, ctl)); }
    catch (e) { healthEvent(s, { type: "failure", at: now(), reason: "unknown", detail: (e as Error).message.slice(0, 120) }); d.log(`khởi động nguồn ${s.id} lỗi: ${(e as Error).message}`); }
  };
  const stopSource = async (s: Source, why: Parameters<Source["stop"]>[0]) => {
    controllers.get(s.id)?.abort(); controllers.delete(s.id);
    try { await s.stop(why); } catch (e) { d.log(`dừng nguồn ${s.id} lỗi: ${(e as Error).message}`); }
  };

  /** Quyết định lại cho mọi tin còn "pending" (app sập giữa ghi và quyết định) TRƯỚC khi start nguồn. */
  const reconcile = () => {
    let n = 0;
    for (const it of store.listPending()) {
      try {
        const norm = pendingToDecideItem(it);
        const ctx = decideContext({ sourceId: it.sourceId, conversation: it.conversationId ? { id: it.conversationId } : undefined } as unknown as NormalizedItem, 0, it.conversationId);
        const dec = decide(norm, ctx, rules());
        const { seq: _s, ...rest } = dec;
        store.recordDecision(it.id, rest);
        if (dec.verdict === "show") showWindow.record(it.sourceId, it.conversationId, ctx.at); // trần chống bão áp dụng cả khi quyết định lại sau sập
        n++;
      } catch (e) { d.log(`reconcile lỗi: ${(e as Error).message}`); }
    }
    return n;
  };
  const pendingToDecideItem = (it: StoredItem) => ({
    id: it.id, sourceId: it.sourceId, logicalSource: it.logicalSource, kind: it.kind, title: it.title, preview: it.preview, sensitivity: it.sensitivity,
    receivedAt: it.receivedAt, reliability: it.reliability, ...(it.conversationId ? { conversationId: it.conversationId } : {}),
    ...(it.sender ? { senderKey: it.sender.key, senderName: it.sender.name, vip: it.sender.vip } : {}),
    ...(it.priority > 1 ? { hintPriority: it.priority } : {}),
  });

  // ------------------------------------------------------------------ vòng đời
  async function start() {
    if (started) return;
    started = true;
    let broken = false;
    try {
      if (store.checkDue()) {
        const bad = store.verifyInvariants();
        broken = bad.some((b) => b.startsWith("integrity_check:"));
        if (bad.length) d.log(`kho hộp thư: bất biến lệch: ${bad.join("; ").slice(0, 500)}`);
        if (!broken) store.noteChecked();
      }
    } catch (e) { broken = isCorruptError(e); }
    if (broken) await repairStore();
    try { store.purge(); } catch (e) { d.log(`purge lỗi: ${(e as Error).message}`); }
    const n = reconcile();
    if (n) d.log(`đã quyết định lại ${n} tin còn chờ sau lần tắt đột ngột`);
    for (const s of d.sources) await startSource(s);
    for (const s of d.sources) void s.catchUp({ reason: "startup", since: lastTickAt }).catch(() => undefined);
    changed();
  }
  async function stop(why: Parameters<Source["stop"]>[0] = "app-quit") {
    if (!started) return;
    started = false;
    for (const s of d.sources) await stopSource(s, why);
  }

  /** Gọi mỗi phút (bộ lập lịch của app). */
  function tick() {
    if (!started) return;
    const at = now();
    // Hoãn hết hạn → tin hiện lại đúng một lần.
    try { if (store.takeDueSnoozes().length) changed(); } catch (e) { d.log(`hoãn lỗi: ${(e as Error).message}`); }
    // Nhắc lại tin khẩn chưa xử lý (15', 30', 30', tối đa 3 lần). Chống bão nhắc: sau bão tin hoặc sau khi máy ngủ có thể có hàng
    // chục tin khẩn cùng quá hạn; mỗi phút chỉ bắn ≤ MAX_REMINDS_PER_MIN lời nhắc, mỗi cuộc trò chuyện một lời (các tin còn lại của
    // cuộc đó được tính là đã nhắc cùng), phần chưa tới lượt giữ nguyên hạn để nhịp sau bắn tiếp — không bỏ rơi, không dội cùng lúc.
    // Đang yên lặng (DND/họp, hồ sơ yên lặng, khóa máy, chia sẻ màn hình, toàn màn hình): lời nhắc không thể hiện được nên KHÔNG chạy bước nhắc,
    // để không đốt bộ đếm (3 lần) vào khoảng im lặng. Tin vẫn quá hạn, hết yên lặng thì nhắc ngay (trần mỗi phút giữ nguyên), kèm tóm tắt "Bạn đã bỏ lỡ" (B2).
    if (!isQuiet(d.context())) {
      try {
        const policy = policyFrom(settings().remindMinutes);
        const due = store.dueReminders().sort((a, b) => b.priority - a.priority || (a.remind.nextAt ?? 0) - (b.remind.nextAt ?? 0));
        const firedGroups = new Set<string>();
        while (remindFired.length && remindFired[0]! <= at - MIN) remindFired.shift();
        for (const it of due) {
          const step = remindStep({ priority: it.priority, kind: it.kind, state: it.state, silenced: it.silenced, ...(it.snoozedUntil !== undefined ? { snoozedUntil: it.snoozedUntil } : {}), verdict: it.decision.verdict, receivedAt: it.receivedAt, remind: it.remind }, at, policy);
          if (step.fire) {
            const group = it.conversationId ?? `src:${it.sourceId}`;
            if (!firedGroups.has(group)) {
              if (remindFired.length >= MAX_REMINDS_PER_MIN) continue;
              firedGroups.add(group); remindFired.push(at);
              store.setRemind(it.id, step.remind);
              d.remind(toView(it, true));
              continue;
            }
          }
          store.setRemind(it.id, step.remind);
        }
      } catch (e) { d.log(`nhắc lại lỗi: ${(e as Error).message}`); }
    }
    // Kho vừa lỗi ghi: kéo lại tin của nguồn đó (toast: Action Center; agent/lịch: hàng đợi giữ trong nguồn). Idempotent nên thử lại bao nhiêu lần cũng được.
    for (const id of [...retryCatchUp]) {
      retryCatchUp.delete(id);
      const s = srcById.get(id);
      if (s) void s.catchUp({ reason: "timer", since: lastTickAt }).then((r) => { if (r.error) healthEvent(s, { type: "failure", at: now(), reason: r.error }); }, () => undefined);
    }
    for (const s of d.sources) healthEvent(s, { type: "tick", at });
    try { store.expireSearchIndex(); } catch { /* bỏ qua */ }
    try { store.sweepOtp(); } catch { /* bỏ qua */ }
    // Hồ sơ yên lặng vừa kết thúc → mở cửa sổ tóm tắt "Bạn đã bỏ lỡ".
    observeQuiet(at);
    // Riêng tư / chia sẻ màn hình bật hay tắt: vẽ lại icon trên viên thuốc.
    if (discreet() !== wasDiscreet) { wasDiscreet = !wasDiscreet; changed(); }
    lastTickAt = at;
    if (new Date(at).getMinutes() === 0) { try { store.purge(); changed(); } catch { /* bỏ qua */ } }
  }

  /** Máy dậy/mở khóa/có mạng lại: bù tin đã lỡ. Nhập idempotent nên chạy trùng không nhân đôi. */
  async function catchUpAll(reason: WakeReason) {
    if (!started) return;
    const since = lastTickAt;
    for (const s of d.sources) {
      try { const r = await s.catchUp({ reason, since }); if (r.error) healthEvent(s, { type: "failure", at: now(), reason: r.error }); else healthEvent(s, { type: "success", at: now() }); }
      catch (e) { d.log(`bù tin ${s.id} lỗi: ${(e as Error).message}`); }
    }
    tick();
  }

  // ------------------------------------------------------------------ API cho IPC
  const list = (q: InboxQuery): InboxListResult => {
    const r = store.query(q);
    return { items: r.items.map((it) => toView(it)), counts: r.counts, query: q };
  };

  const mark = (id: string, action: InboxMarkAction): boolean => {
    const it = store.get(id);
    if (!it) return false;
    let ok = true;
    switch (action) {
      case "read": ok = store.setState(id, "read"); break;
      case "unread": ok = store.setState(id, "seen"); break;
      case "handled": ok = store.setState(id, "handled"); store.dropOtp(id); break;
      case "dismissed": ok = store.setState(id, "dismissed"); store.dropOtp(id); break;
      case "pin": case "unpin": ok = !!it.conversationId && store.setPinned(it.conversationId, action === "pin"); break;
      case "mute-conversation": ok = !!it.conversationId && store.muteConversation(it.conversationId, "forever"); break;
      case "unmute-conversation": ok = !!it.conversationId && store.muteConversation(it.conversationId, null); break;
      case "always-important": {
        const name = it.sender?.name;
        if (name) d.saveSettings({ vipNames: [...new Set([...settings().vipNames, name])] }); else ok = false;
        break;
      }
      case "never-show-kind": store.setMute("logical_source", it.logicalSource, "mute", null, "user"); break;
    }
    changed();
    return ok;
  };

  const markAll = (action: "read" | "handled", ids?: string[]): number => {
    const target = ids ?? openItems().filter((i) => i.state === "new" || i.state === "seen").map((i) => i.id);
    let n = 0;
    for (const id of target) if (store.setState(id, action)) n++;
    changed();
    return n;
  };

  const snooze = (ids: string[], until: number): boolean => {
    let ok = true;
    for (const id of ids) ok = store.snooze(id, until) && ok;
    changed();
    return ok;
  };

  const explainItem = (id: string): InboxExplain | null => {
    const decs = store.decisions(id);
    return decs.length ? explain(id, decs) : null;
  };

  const healthViews = (): InboxHealthView[] =>
    d.sources.map((s) => {
      const h = healthOf(s).health;
      const live = s.health();
      const merged = { ...h, ...(live.detail && !h.detail ? { detail: live.detail } : {}), counters: store.counters(s.id, day()) };
      const v = toHealthView(merged, healthSourceLabel(s.id, lang()));
      const fix = h.reason ? FIX_URI[h.reason] : undefined;
      return fix && s.id === "windows-toast" ? { ...v, fixUri: fix } : v;
    });

  const selfTest = async (): Promise<InboxSelfTestResult> => {
    const s = d.sources.find((x) => typeof x.selfTest === "function");
    if (!s) return { ok: false, error: "Không có nguồn nào hỗ trợ thông báo thử" };
    try {
      const r = await s.selfTest!();
      if (!r.ok && !r.notReady) healthEvent(s, { type: "failure", at: now(), reason: r.reason ?? "unknown", ...(r.detail ? { detail: r.detail } : {}) });
      return r.ok ? { ok: true, ...(r.latencyMs !== undefined ? { latencyMs: r.latencyMs } : {}) } : { ok: false, error: r.detail ?? r.reason ?? "unknown" };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  };

  const wipe = async (): Promise<boolean> => {
    const was = started;
    if (was) await stop("restart");
    try { await store.wipe(); } catch (e) { d.log(`xóa hộp thư lỗi: ${(e as Error).message}`); return false; }
    digestShown.clear(); digestWindow = undefined; plain.clear();
    if (was) await start();
    changed();
    return true;
  };

  /** Mọi tin còn mở (new/seen/read), phân trang qua trần 500 của một truy vấn: bản tóm tắt không được cắt tin. */
  const openItems = (): StoredItem[] => {
    const out: StoredItem[] = [];
    for (let offset = 0; ; offset += DIGEST_PAGE) {
      const page = store.query({ filter: "all", limit: DIGEST_PAGE, offset, includeHandled: false });
      out.push(...page.items);
      if (page.items.length < DIGEST_PAGE || out.length >= page.total) break;
    }
    return out;
  };
  const digest = (): InboxDigest | null => {
    if (!digestWindow) return null;
    const items: DigestItem[] = openItems().map((i) => ({
      appName: appOf(i).name, id: i.id, logicalSource: i.logicalSource, ...(i.sender ? { senderKey: i.sender.key, senderName: i.sender.name } : {}),
      priority: i.priority, receivedAt: i.receivedAt, verdict: i.decision.verdict, state: i.state, sensitivity: i.sensitivity,
    }));
    const r = buildDigest(items, { ...digestWindow, already: digestShown, lang: lang() });
    return r.total ? r : null;
  };
  /** Người dùng đã xem/đóng thẻ "Bạn đã bỏ lỡ": các tin trong đó không hiện lại ở lần hỏi sau (không đổi trạng thái tin, không xóa gì). */
  const dismissDigest = (): number => {
    const r = digest();
    if (!r) return 0;
    for (const g of r.groups) for (const id of g.itemIds) digestShown.add(id);
    return r.total;
  };

  const open = (idOrFix: string): boolean => {
    if (idOrFix.startsWith("fix:")) {
      const s = srcById.get(idOrFix.slice(4));
      const reason = s ? healthOf(s).health.reason : undefined;
      const uri = s && s.id === "windows-toast" && reason ? FIX_URI[reason] : undefined;
      if (!uri || !/^(ms-settings:|https:)/.test(uri)) return false;
      d.openFix(uri);
      return true;
    }
    const it = store.get(idOrFix);
    if (!it) return false;
    let ok: boolean;
    if (it.kind === "agent") {
      // Không bao giờ mở liên kết: mục lưu từ trước còn mang aumid "cli"/"vscode" (explorer.exe shell:AppsFolder\cli). externalId = "loại|phiên|…".
      const sid = it.externalId?.split("|")[1];
      ok = !!sid && d.openAgent?.(sid) === true;
    } else ok = d.openLink(it.deepLink);
    if (ok) store.setState(it.id, "read");
    changed();
    return ok;
  };

  /**
   * Việc của agent đã được xem / đã qua: đánh dấu các mục hộp thư của PHIÊN đó (loại: perm = xin quyền, waiting, ask = cần làm tiếp, done).
   * `read` = người dùng đã xem (nhấp vào thông báo); `handled` = tình huống đã qua (đã trả lời, phiên kết thúc): không còn huy hiệu và không còn trong danh sách mở.
   * `requestId` chỉ với perm: chỉ yêu cầu đó. Trả số mục đổi.
   */
  const markAgent = (sessionId: string, kinds: ReadonlyArray<"perm" | "waiting" | "ask" | "done">, to: "read" | "handled", requestId?: number): number => {
    if (!sessionId || sessionId.length > 200) return 0;
    const prefixes = kinds.map((k) => (k === "perm" && requestId !== undefined ? `=perm|${sessionId}|${requestId}` : `${k}|${sessionId}|`));
    let n = 0;
    try { n = store.setStateByExternalPrefix("agent", prefixes, to); } catch (e) { d.log(`đánh dấu mục agent lỗi: ${(e as Error).message}`); }
    if (n > 0) changed();
    return n;
  };

  /** Tin của một nguồn (theo external_id phía nguồn) đã được xem trên island: new/seen → read. Trả số mục đổi. */
  const markExternal = (sourceId: string, externalIds: string[]): number => {
    let n = 0;
    try { n = store.markReadAtSource(sourceId, externalIds); } catch (e) { d.log(`đánh dấu đã đọc lỗi: ${(e as Error).message}`); }
    if (n > 0) changed();
    return n;
  };

  const otpCode = (id: string) => store.otpCode(id);

  /**
   * Mã xác thực còn hạn để hiện trong tab (kênh `inbox:otp`). Khi đang che (chia sẻ màn hình + maskOnShare) `code` = null và mã KHÔNG rời main.
   * RAM thuần: không đụng DB khi không có mã nào; không log.
   */
  const otpViews = (): InboxOtpView[] => {
    const masked = maskNow();
    return store.otpActive().map((o) => ({
      id: o.id, ...(o.issuer ? { issuer: o.issuer } : {}), code: masked ? null : o.code, masked, receivedAt: o.receivedAt, expiresAt: o.until,
    }));
  };

  /** Chép mã vào clipboard (cơ chế riêng tư do `copyText` lo). Không bao giờ trả/ghi mã; trả true khi đã chép. */
  const copyCode = (id: string): boolean => {
    const o = store.otpInfo(id);
    if (!o || !d.copyText) return false;
    let ok = false;
    try { ok = d.copyText(o.code) === true; } catch { ok = false; }
    if (ok) { try { store.setState(id, "read"); changed(); } catch { /* bỏ qua */ } }
    return ok;
  };

  return {
    /** Vẽ lại danh sách (vd tên app vừa tra xong). */
    refresh: changed,
    start, stop, tick, catchUpAll, list, mark, markAll, markAgent, markExternal, snooze, explain: explainItem, health: healthViews, selfTest, wipe, digest, dismissDigest, open, otpCode, otpViews, copyCode,
    settings: () => settings(), setSettings: (p: Partial<InboxSettings>) => d.saveSettings(p),
    counts: () => store.counts(),
    /** Chỉ cho test. */
    _ingest: (raw: RawInboxItem, src: Source) => ingestOne(raw, src),
    _item: (id: string): InboxItem | undefined => store.get(id),
    _logical: logicalSourceOf,
  };
}
export type InboxService = ReturnType<typeof createInboxService>;
