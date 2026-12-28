import { spawn } from "node:child_process";
import { app, powerMonitor, shell } from "electron";
import { seal } from "../secure/electron-seal";
import { appIcons } from "../aumid-icons";
import { launchAumid } from "../../core/web-sender";
import { sysClip } from "../clip-api";
import { join } from "node:path";
import type { InboxCounts, InboxSettings, InboxView } from "../../core/inbox-ipc";
import { pendingSuffix } from "../../core/inbox-labels";
import type { DeepLink } from "../../core/inbox-types";
import { ctx as appCtx, dnd, mods } from "../app/context";
import { createInboxService, type InboxService } from "../inbox/service";
import { createAgentSource, type AgentEvent } from "../inbox/sources/agent";
import { createCalendarSource } from "../inbox/sources/calendar";
import { createWindowsToastSource, type ToastHooks } from "../inbox/sources/windows-toast";
import type { Source } from "../inbox/source";
import { InboxStore } from "../inbox/store";
import { createOtpCopier, type OtpCopier } from "../inbox/otp-copy";
import type { KeyWrapper } from "../inbox/crypto";
import { DATA_DIR } from "../paths";
import { emitRecovery } from "../safe-fs";
import { fragmentOf } from "../settings-fragments";
import inboxFragment from "../settings-fragments/inbox";
import privFragment from "../settings-fragments/priv";
import { skipClipHistory } from "./clipboard";
import { calendarTap } from "./calendar";
import { profileQuiet, profileScreenShare } from "./profile";
import type { MainModule, ModuleContext } from "./host";
import { notifAccess, notifResync, notifTap, validAumid } from "./notifications";
import { runPs, writeScript } from "./ps";

/**
 * Module "inbox" (M2): dựng kho (SQLite mã hóa), 3 nguồn (thông báo Windows, agent, lịch) và dịch vụ hộp thư.
 * Đây là chỗ DUY NHẤT của hộp thư biết tới electron; lõi (src/core/inbox-*), kho và dịch vụ đều chạy được ngoài Electron.
 * Cầu nối với phần còn lại của app: notifTap/calendarTap (điểm nghe sẵn có), inboxTap.agent (index.ts), binding từ features/inbox.ts.
 */
export interface InboxBinding {
  /** Lưu cài đặt hộp thư (qua đường cài đặt chung); trả giá trị đã kiểm. */
  patchSettings(p: Partial<InboxSettings>): InboxSettings;
  /** Phát sự kiện tới mọi cửa sổ. */
  broadcast(channel: string, data?: unknown): void;
}

/** Điểm nghe cho index.ts: sự kiện agent (chờ, xong, xin quyền). Trước khi module chạy: bỏ qua. */
export const inboxTap: {
  agent?: (e: AgentEvent) => void;
  /** Việc của agent đã được xem (read) / đã qua (handled): xem InboxService.markAgent. Trước khi module chạy: bỏ qua. */
  agentMark?: (sessionId: string, kinds: ReadonlyArray<"perm" | "waiting" | "ask" | "done">, to: "read" | "handled", requestId?: number) => number;
  /** Mở mục của agent = đưa phiên lên trước (app/notices.ts gắn, sống suốt app nên stop() không gỡ). */
  openAgent?: (sessionId: string) => boolean;
} = {};

let binding: InboxBinding | undefined;
let current: { svc: InboxService; store: InboxStore } | undefined;
export const bindInbox = (b: InboxBinding) => { binding = b; };
export const getInbox = (): InboxService | undefined => current?.svc;
/** Chế độ kho, để hiện trạng thái (ví dụ "đang ở RAM vì không có khóa"). */
export const inboxMode = (): { mode: string; reason?: string; orphanedTo?: string } | undefined =>
  current ? { mode: current.store.mode as string, ...(current.store.memoryReason ? { reason: current.store.memoryReason } : {}), ...(current.store.orphanedTo ? { orphanedTo: current.store.orphanedTo } : {}) } : undefined;

const URI_SCHEMES = new Set(["https:", "mailto:", "tg:", "ms-teams:", "slack:", "discord:", "zalo:", "ms-settings:"]);
export const safeUri = (u: string): boolean => {
  if (typeof u !== "string" || u.length > 2048 || /[\u0000-\u001f]/.test(u)) return false;
  try { return URI_SCHEMES.has(new URL(u).protocol); } catch { return false; }
};

/** safeStorage (DPAPI) bọc khóa dữ liệu; không có khóa hệ điều hành thì kho tự chạy ở RAM. */
const keyWrapper: KeyWrapper = {
  available: () => seal.available(),
  wrap: (s) => seal.seal(s),
  unwrap: (b) => seal.open(b),
};

// Toast thử mượn AUMID của PowerShell (luôn có sẵn, luôn được phép). Marker chỉ gồm chữ/số/gạch ngang.
const TEST_TOAST = String.raw`
param([string]$Marker)
$null=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
$null=[Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime]
if($Marker -notmatch '^[A-Za-z0-9-]{1,40}$'){ exit 2 }
$x=New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$Marker</text><text>Kiem tra hop thu Agent Island</text></binding></visual></toast>")
$id='{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show([Windows.UI.Notifications.ToastNotification]::new($x))
`;

const toastHooks: ToastHooks = {
  platform: process.platform,
  attach(h) {
    notifTap.add = (a) => h.add({ winId: a.winId, app: a.app, ...(a.aumid ? { aumid: a.aumid } : {}), ...(a.site ? { site: a.site } : {}), ...(a.idAumid !== undefined ? { idAumid: a.idAumid } : {}), title: a.title, body: a.body, at: a.at, ...(a.replay ? { replay: true } : {}) });
    notifTap.gone = h.gone;
    notifTap.access = h.access;
    notifTap.exit = h.exit;
    return () => { notifTap.add = undefined; notifTap.gone = undefined; notifTap.access = undefined; notifTap.exit = undefined; };
  },
  resync: () => notifResync(),
  accessNow: () => notifAccess().status,
  async showTestToast(marker) {
    if (process.platform !== "win32" || !/^[A-Za-z0-9-]{1,40}$/.test(marker)) return false;
    try { await runPs(writeScript("inbox-test-toast.ps1", TEST_TOAST), [marker], 10_000); return true; } catch { return false; }
  },
};

function openLink(link: DeepLink): boolean {
  if (link.kind === "aumid") {
    if (!validAumid(link.aumid) || process.platform !== "win32") return false;
    // launchAumid: tin lưu từ trước còn mang mục "!App" ẩn của Edge.
    const p = spawn("explorer.exe", [`shell:AppsFolder\\${launchAumid(link.aumid)}`], { windowsHide: true, detached: true, stdio: "ignore" });
    p.on("error", () => { /* bỏ qua */ });
    p.unref();
    return true;
  }
  if (link.kind === "uri" && safeUri(link.uri)) { void shell.openExternal(link.uri).catch(() => { /* bỏ qua */ }); return true; }
  return false;
}

let timer: NodeJS.Timeout | undefined;
let unsub: Array<() => void> = [];
let locked = false;
let copier: OtpCopier | undefined;
const lang = (): "vi" | "en" => (appCtx.settings?.language === "en" ? "en" : "vi");

export const mainModule: MainModule = {
  id: "inbox",
  get requiredPermissions() { return [lang() === "en" ? "The inbox uses Windows notifications enabled in Notification Center (optional) and the app's own data; no extra permission needed." : "Hộp thư dùng thông báo Windows đã bật ở mục Trung tâm thông báo (tùy chọn) và dữ liệu của chính app; không cần quyền thêm."]; },
  async start(mctx: ModuleContext) {
    // start() lần hai mà chưa qua stop(): dọn bản cũ trước (timer, nghe pin, kho), không để interval/nghe mồ côi (B5).
    if (current || timer || unsub.length) { try { await mainModule.stop(); } catch { /* bản cũ đang tắt */ } }
    const s = fragmentOf(mctx.settings(), inboxFragment);
    const store = await InboxStore.open({
      persist: s.persist, dir: join(DATA_DIR, "inbox"), keyWrapper, appVersion: app.getVersion(), maxItems: s.maxItems,
      retention: { messageDays: s.retentionDaysMessages, calendarDays: s.retentionDaysCalendar },
    });
    if (store.orphanedTo) mctx.log(`hộp thư cũ không đọc được, đã đổi tên: ${store.orphanedTo}`);
    if (store.memoryReason && s.persist) mctx.log(`đang chạy ở RAM (${store.memoryReason}): tin sẽ mất khi tắt app`);

    const toast = createWindowsToastSource(toastHooks, validAumid);
    const agent = createAgentSource();
    const cal = createCalendarSource(lang);
    const sources: Source[] = [toast, agent, cal];

    /** Hộp thư cũ phải để sang một bên: người dùng cần biết (thông báo + trang Sức khỏe), không chỉ thấy hộp thư tự dưng trống. */
    const tellLost = () => emitRecovery({ at: Date.now(), file: join(DATA_DIR, "inbox", "inbox.db"), label: "inbox", kind: "lost", problem: store.orphanReason === "corrupt" ? "syntax" : "undecryptable", ...(store.orphanedTo ? { quarantinedTo: store.orphanedTo } : {}) });
    const svc = createInboxService({
      store, sources, onRebuilt: tellLost,
      settings: () => fragmentOf(appCtx.settings, inboxFragment),
      saveSettings: (p) => binding?.patchSettings(p) ?? fragmentOf(appCtx.settings, inboxFragment),
      log: (m) => mctx.log(m),
      context: () => ({
        dnd: dnd(), dndOwners: mods.host.dndOwners(), quietProfile: profileQuiet(), locked, screenShare: profileScreenShare(),
        fullscreen: !!appCtx.fullscreenWatch?.isFullscreen(),
      }),
      onChanged: (counts: InboxCounts, topPriority: number, latestIconKey?: string) => { mctx.setData({ counts, topPriority, ...(latestIconKey ? { latestIconKey } : {}) }); binding?.broadcast("inbox:changed", { counts }); },
      remind: (v: InboxView) => {
        mctx.emit({ key: `remind|${v.id}`, priority: 3, persistent: false, expiresAt: Date.now() + 12_000,
          summary: { icon: "inbox", text: v.sensitive ? v.sourceLabel : v.title || v.sourceLabel, sub: `${v.sourceLabel} · ${pendingSuffix(lang())}`, tone: "wait", ...(v.iconKey ? { iconKey: v.iconKey } : {}) }, data: { id: v.id } });
      },
      lang,
      appIdentity: (aumid) => {
        const iconKey = appIcons.register(aumid);
        if (!iconKey) return undefined;
        const name = appIcons.nameOf(iconKey);
        if (name === undefined) appIcons.warm(iconKey); // tra xong thì onNames bên dưới vẽ lại nhãn
        return { iconKey, ...(name ? { name } : {}) };
      },
      siteIcon: (host) => appIcons.site(host),
      privacy: () => !!appCtx.settings.privacyMode || mods.host.privacyRequested(),
      openLink,
      openAgent: (sid) => inboxTap.openAgent?.(sid) ?? false,
      openFix: (uri) => { void shell.openExternal(uri).catch(() => { /* bỏ qua */ }); },
      // M10 (14.4): TTL mã OTP + che khi chia sẻ màn hình lấy từ mảnh cài đặt `priv`; chép mã không vào lịch sử clipboard, tự xóa sau 30 s.
      otpTtlMin: () => fragmentOf(appCtx.settings, privFragment).otpTtlMin,
      maskOnShare: () => fragmentOf(appCtx.settings, privFragment).maskOnShare,
      copyText: (text) => (copier ??= createOtpCopier({
        clipboard: sysClip,
        skipHistory: skipClipHistory,
      })).copy(text),
    });
    current = { svc, store };
    unsub.push(appIcons.onNames(() => svc.refresh()));

    inboxTap.agent = (e) => agent.push(e);
    inboxTap.agentMark = (sid, kinds, to, rid) => svc.markAgent(sid, kinds, to, rid);
    calendarTap.reminder = (r) => cal.push(r);
    const on = (ev: string, fn: () => void) => { (powerMonitor as unknown as { on(e: string, f: () => void): void }).on(ev, fn); unsub.push(() => (powerMonitor as unknown as { removeListener(e: string, f: () => void): void }).removeListener(ev, fn)); };
    on("lock-screen", () => { locked = true; try { store.dropSearchIndex(); } catch { /* bỏ qua */ } });
    on("unlock-screen", () => { locked = false; void svc.catchUpAll("unlock"); });
    on("resume", () => { void svc.catchUpAll("resume"); });

    if (store.orphanedTo) tellLost();
    await svc.start();
    timer = setInterval(() => { try { svc.tick(); } catch (err) { mctx.log(`tick lỗi: ${(err as Error).message}`); } }, 60_000);
    timer.unref?.();
  },
  async stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
    for (const u of unsub) u();
    unsub = [];
    inboxTap.agent = undefined;
    inboxTap.agentMark = undefined;
    calendarTap.reminder = undefined;
    copier?.flush(); copier = undefined; // đang giữ mã trên clipboard thì xóa ngay (chỉ khi vẫn là mã đó)
    const c = current; current = undefined;
    if (c) { try { await c.svc.stop(); } catch { /* đang tắt */ } try { c.store.close(); } catch { /* đang tắt */ } }
  },
};
