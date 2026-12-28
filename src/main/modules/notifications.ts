import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { NOTIF_ACTIVE_WINDOW_MS, NOTIF_DEEP_IDLE_AFTER_MS, NOTIF_POLL_ECO_MS, NOTIF_POLL_MS } from "../../core/poll-pace";
import { isPowerSaving, onPowerSaving } from "../power";
import { detectOtp, dndReason, maskOtp, missedText, MissedTracker, pendingText, vipMatch } from "../../core/notif-rules";
import { suppressFocusNotification } from "../focus/suppress";
import { fragmentOf } from "../settings-fragments";
import notifFragment from "../settings-fragments/notifications";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { spawnPs, writeScript } from "./ps";
import { builtinIconKey, iconKeyOf, isSelfToast, validAumid } from "../../core/app-identity";
import { appIcons, ICON_CS } from "../aumid-icons";
import { winSenderDb } from "../win-sender-db";
import { launchAumid, needsSenderRow, parseWebSender, resolveWebSender } from "../../core/web-sender";
import { isBareDomain, siteName, siteOfHost } from "../../core/web-sites";
import { settingsListeners } from "../app/context";
import { createSelfRemoved } from "../inbox/self-removed";
import { createHelperSupervisor, type HelperSupervisor } from "../../core/recovery-supervisor";

/**
 * Module "notifications" (Agent F): trung tâm thông báo của island.
 * 1. Thông báo nội bộ: module khác gọi pushNotification() để đẩy lên island.
 * 2. (Tùy chọn, mặc định TẮT, cần đồng ý) chép thông báo Windows bằng UserNotificationListener.
 *    Đã kiểm trên Windows 11 (bản cài không đóng gói, như NSIS): GetAccessStatus() = Allowed khi người dùng bật
 *    "Cho phép ứng dụng truy cập thông báo"; đọc + xóa toast được; sự kiện NotificationChanged KHÔNG dùng được
 *    (0x80070490) → đọc lại 100–300 ms/lần (xem NOTIF_POLL_*). Windows chỉ cho đọc phần hiển thị (app, chữ): KHÔNG trả lời/bấm nút thay
 *    được → bấm thông báo chỉ MỞ app gửi nó. Không ghi đĩa, không ghi log nội dung. Chi tiết: NOTES/peeks-media.md.
 *    Thông báo của trang web (trình duyệt): đọc thêm CHỈ ĐỌC cơ sở dữ liệu thông báo của Windows để biết trang nào
 *    (main/win-sender-db.ts, core/web-sender.ts).
 */
/** Chu kỳ đọc: ngắn khi vừa có thay đổi/đang hoạt động (toast hiện nhanh trong hộp thư), dài hơn khi rảnh lâu để tiết kiệm CPU. */
export const NOTIF_POLL_ACTIVE_MS = NOTIF_POLL_MS.active;
export const NOTIF_POLL_IDLE_MS = NOTIF_POLL_MS.idle;
/** Chờ tối đa để tra icon của một app mới trước khi phát thông báo của nó (chỉ lần đầu của mỗi app). */
export const PROBE_ICON_WAIT_MS = 250;
/** Sau chừng này ms không có thay đổi thì chuyển sang chu kỳ rảnh; sau NOTIF_DEEP_IDLE_AFTER_MS thì rất rảnh; dùng pin chậm hơn (≤ 1 s). Xem core/poll-pace.ts. */
export { NOTIF_ACTIVE_WINDOW_MS };
export const WIN_PROBE = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications,ContentType=WindowsRuntime]
$null=[Windows.UI.Notifications.KnownNotificationBindings,Windows.UI.Notifications,ContentType=WindowsRuntime]
Add-Type -TypeDefinition 'using System;using System.Threading;using System.Collections.Concurrent;public static class AiNIn{public static ConcurrentQueue<string> Q=new ConcurrentQueue<string>();public static volatile bool Closed;public static void Start(){var t=new Thread(()=>{try{string l;while((l=Console.In.ReadLine())!=null)Q.Enqueue(l);}catch{}Closed=true;});t.IsBackground=true;t.Start();}}'
[AiNIn]::Start()
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1'})[0]
function Await($op,$t){$n=$asTask.MakeGenericMethod($t).Invoke($null,@($op));if(-not $n.Wait(4000)){return $null};$n.Result}
function Out($o){ [Console]::Out.WriteLine(($o|ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
$l=[Windows.UI.Notifications.Management.UserNotificationListener]::Current
$listT=[System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]]
$known=$null; $lastAccess=''; $resync=$false; $eco=$false; $lastAct=[Environment]::TickCount
$iconSrc=@'
${ICON_CS}
'@
$iconInit=$false; $iconOk=$false; $iconSeen=@{}
function Init-Icons(){
  try {
    Add-Type -AssemblyName System.Drawing
    Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition $iconSrc
    # Làm nóng shell một lần (lượt đầu chậm hơn hẳn) để app đầu tiên không quá hạn.
    $null=[AiAumidIcon]::ReadBounded('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe', 64, 1500)
    $script:iconOk=$true
  } catch {}
}
# Icon đi TRƯỚC thông báo (mỗi app một lần, chờ có hạn): main có đúng ảnh ngay khi dựng thẻ. Chỉ đọc shell, không ghi đĩa.
function EmitIcon($id){
  if(-not $iconOk -or -not $id -or $iconSeen.ContainsKey($id)){ return }
  $iconSeen[$id]=1
  if($id.Length -gt 256 -or $id -notmatch '^[A-Za-z0-9._\-{}\\!]+$' -or $id.Contains('..')){ return }
  try { $r=[AiAumidIcon]::ReadBounded($id, 64, ${PROBE_ICON_WAIT_MS}); if($r){ Out @{icon=@{aumid=$id;name=$r[0];png=$r[1]}} } } catch {}
}
function EmitAdd($n,$replay){
  try {
    $b=$n.Notification.Visual.GetBinding([Windows.UI.Notifications.KnownNotificationBindings]::ToastGeneric)
    $tx=@(); if($b){ $tx=@($b.GetTextElements()|%{ [string]$_.Text }) }
    $app=''; $aumid=''
    # Đọc riêng: sender theo trang của Edge có thể không có DisplayInfo, AUMID vẫn phải tới.
    try { $aumid=[string]$n.AppInfo.AppUserModelId } catch {}
    try { $app=[string]$n.AppInfo.DisplayInfo.DisplayName } catch {}
    # Chromium ghi nguồn gốc trang thành dòng chữ cuối (attribution): vẫn nằm trong body, kèm riêng khi có ít nhất 3 dòng.
    $tail=''; if($tx.Count -ge 3){ $tail=$tx[$tx.Count-1] }
    EmitIcon $aumid
    Out @{add=@{id=[int64]$n.Id;app=$app;aumid=$aumid;title=($tx|Select-Object -First 1);body=(($tx|Select-Object -Skip 1) -join [string][char]10);at=$n.CreationTime.ToUnixTimeMilliseconds();replay=$replay;tail=$tail}}
  } catch {}
}
while(-not [AiNIn]::Closed){
  $cmd=$null
  while([AiNIn]::Q.TryDequeue([ref]$cmd)){
    if($cmd -match '^eco:([01])$'){ $eco=($Matches[1] -eq '1'); continue } # đổi chế độ pin không phải "hoạt động": không kéo nhịp về nhanh
    $lastAct=[Environment]::TickCount
    if($cmd -match '^remove:(\d{1,10})$'){ try { $l.RemoveNotification([uint32]$Matches[1]) } catch {} }
    elseif($cmd -eq 'resync'){ $resync=$true }
  }
  $acc=[string]$l.GetAccessStatus()
  if($acc -ne $lastAccess){ $lastAccess=$acc; Out @{access=$acc} }
  if($acc -ne 'Allowed'){ $known=$null; for($i=0;$i -lt 50 -and -not [AiNIn]::Closed;$i++){ Start-Sleep -Milliseconds 100 }; continue }
  $list=Await ($l.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) $listT
  if($list -ne $null){
    $ids=@{}; foreach($n in $list){ $ids[[string]$n.Id]=1 }
    # Lệnh resync (máy vừa dậy/mở khóa, hoặc tiến trình vừa được chạy lại sau khi chết): phát lại TẤT CẢ cho hộp thư (nhập lũy đẳng), island không báo lại.
    # Xử lý ở MỌI lượt (trước đây chỉ khi $known còn rỗng nên lệnh gửi sau lượt đầu bị bỏ qua).
    $replayed=$false
    if($resync){ foreach($n in $list){ EmitAdd $n $true }; $resync=$false; $replayed=$true }
    if($known -eq $null){
      # Thông báo đã có lúc bật: không phải tin mới.
      $known=$ids
    }
    else {
      $gone=@($known.Keys|?{ -not $ids.ContainsKey($_) })
      if($gone.Count){ $lastAct=[Environment]::TickCount; Out @{gone=$gone} }
      foreach($n in $list){
        if($known.ContainsKey([string]$n.Id)){ continue }
        if($replayed){ continue }
        $lastAct=[Environment]::TickCount; EmitAdd $n $false
      }
      $known=$ids
    }
  }
  # Sau lượt đọc đầu (đã chốt danh sách cũ): nạp bộ tra icon, không làm lệch việc nhận ra tin mới.
  if(-not $iconInit){ $iconInit=$true; Init-Icons }
  if([AiNIn]::Q.IsEmpty -and -not [AiNIn]::Closed){
    # Nhịp đọc theo độ "rảnh" và pin (hằng số chung với core/poll-pace.ts: notifPollMs): lâu không có thông báo thì chậm dần, dùng pin chậm hơn, tối đa 1 s.
    $age=[Environment]::TickCount - $lastAct
    if($age -lt ${NOTIF_ACTIVE_WINDOW_MS}){ if($eco){ Start-Sleep -Milliseconds ${NOTIF_POLL_ECO_MS.active} } else { Start-Sleep -Milliseconds ${NOTIF_POLL_ACTIVE_MS} } }
    elseif($age -lt ${NOTIF_DEEP_IDLE_AFTER_MS}){ if($eco){ Start-Sleep -Milliseconds ${NOTIF_POLL_ECO_MS.idle} } else { Start-Sleep -Milliseconds ${NOTIF_POLL_IDLE_MS} } }
    else { if($eco){ Start-Sleep -Milliseconds ${NOTIF_POLL_ECO_MS.deep} } else { Start-Sleep -Milliseconds ${NOTIF_POLL_MS.deep} } }
  }
}
`;

export type NotifSource = "windows" | "island";
export interface IslandNotification {
  id: string;
  source: NotifSource;
  app: string;
  title: string;
  body: string;
  at: number;
  tone?: "info" | "done" | "warn" | "danger";
  /** Từ app / người gửi ưu tiên (Cài đặt › Trung tâm thông báo). */
  vip?: boolean;
  /** Có mã OTP / mã xác thực: hiện nút "Chép mã" (mã KHÔNG gửi xuống renderer). */
  hasCode?: boolean;
  /** Khóa icon của app gửi (hỏi ảnh qua notif:icon); không có khi Windows không cho biết AUMID. */
  iconKey?: string;
}
/** Bản ghi nội bộ: giữ thêm id Windows + AUMID + mã OTP (không gửi xuống renderer). */
interface Entry extends Omit<IslandNotification, "hasCode"> {
  winId?: number; aumid?: string; code?: string; recvAt?: number; /** Nhắc việc do chính người dùng đặt giờ. */ reminder?: boolean;
  /** Thông báo của trang web: `app` là tên trang, `via` là tên trình duyệt (vẫn khớp danh sách ưu tiên), `site` là host. */
  via?: string;
  site?: string;
}

/**
 * Nội dung đang ẩn (riêng tư, tắt "Hiện nội dung", đang họp / tập trung): miền của trang NGOÀI bảng có thể nhạy cảm, nên
 * hiện trình duyệt thay cho trang. Trang trong bảng giữ tên như một app.
 */
function discreet<T extends Omit<Entry, "id">>(e: T, lang: "vi" | "en"): T {
  if (!e.site || siteOfHost(e.site)) return e;
  const key = e.aumid ? appIcons.register(e.aumid) : undefined;
  // Với sender theo trang, Windows có thể đặt tên app chính là miền: không dùng.
  const app = [key ? appIcons.nameOf(key) : undefined, e.via].find((n) => n && !isBareDomain(n)) || (lang === "en" ? "Browser" : "Trình duyệt");
  const { iconKey: _k, ...rest } = e;
  return { ...rest, app, title: e.title === e.app ? app : e.title, ...(key ? { iconKey: key } : {}) } as T;
}

/** "Nhắc lại sau" (phút) và thời gian giữ mã OTP trước khi che (ms). */
export const SNOOZE_MIN = 15;
export const CODE_TTL_MS = 10 * 60_000;

export const MAX_ITEMS = 50;
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, n) : "");

export { validAumid };

export type WinAdd = {
  winId: number; app: string; aumid?: string; title: string; body: string; at: number; replay?: boolean;
  /** Host của trang web gửi. */
  site?: string;
  /** Dòng chữ cuối khi toast có ít nhất 3 dòng (chỗ trình duyệt ghi nguồn gốc); chỉ dùng để suy trang. */
  tail?: string;
  /** AUMID tiến trình đọc báo, khi `aumid` được đổi ("!App", ID theo trang) hoặc bổ sung từ cơ sở dữ liệu. */
  idAumid?: string;
};
export type WinLine = { access: string } | { gone: number[] } | { add: WinAdd } | { icon: { aumid: string; name: string; png: string } };

/** Một dòng JSON từ tiến trình đọc thông báo (dữ liệu từ app khác: không tin cậy). */
export function parseWinLine(line: string, now = Date.now()): WinLine | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  if (typeof r.access === "string") return { access: clip(r.access, 20) };
  if (r.gone !== undefined) {
    const arr = Array.isArray(r.gone) ? r.gone : [r.gone];
    return { gone: arr.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff).slice(0, 500) };
  }
  if (r.icon && typeof r.icon === "object") {
    const i = r.icon as Record<string, unknown>;
    // png được kiểm (đúng PNG, trong trần) ở appIcons.prime.
    return validAumid(i.aumid) ? { icon: { aumid: i.aumid, name: clip(i.name, 80), png: typeof i.png === "string" ? i.png : "" } } : undefined;
  }
  if (r.add && typeof r.add === "object") {
    const a = r.add as Record<string, unknown>;
    const winId = Number(a.id);
    if (!Number.isInteger(winId) || winId < 0 || winId > 0xffffffff) return undefined;
    const at = typeof a.at === "number" && Number.isFinite(a.at) && a.at > 0 ? Math.min(a.at, now) : now;
    const title = clip(a.title, 200), body = clip(a.body, 600), app = clip(a.app, 80);
    if (!title && !body) return undefined;
    // Sender theo trang của Edge không phải AUMID mở được: giữ host, mở bằng Edge.
    const per = parseWebSender(a.aumid);
    const seen = validAumid(a.aumid) ? a.aumid : undefined;
    const aumid = per ? per.hostAumid : seen ? launchAumid(seen) : undefined;
    // Id ngoài của hộp thư phải như bản cũ đã lưu: bản cũ dùng đúng chuỗi "!App", còn ID theo trang thì bỏ (rỗng).
    const idAumid = per ? "" : seen !== aumid ? seen : undefined;
    const tail = clip(a.tail, 300);
    return { add: { winId, app, ...(aumid ? { aumid } : {}), ...(idAumid !== undefined ? { idAumid } : {}), ...(per ? { site: per.host } : {}), ...(tail ? { tail } : {}), title, body, at, ...(a.replay === true ? { replay: true } : {}) } };
  }
  return undefined;
}

/** Danh sách thông báo trong bộ nhớ: mới nhất trước, tối đa 50. Không ghi đĩa. */
export class NotificationCenter {
  private items: Entry[] = [];
  private seq = 0;
  add(n: Omit<Entry, "id">): Entry {
    // Thông báo của trang web mang sẵn iconKey của trang (không lấy icon trình duyệt đè lên).
    const e: Entry = { ...n, id: `${n.source === "windows" ? "w" : "i"}${++this.seq}`, ...(isSelfToast(n.aumid, n.app) ? { iconKey: builtinIconKey("island") } : !n.iconKey && validAumid(n.aumid) ? { iconKey: iconKeyOf(n.aumid) } : {}) };
    this.items = [e, ...this.items].slice(0, MAX_ITEMS);
    return e;
  }
  get(id: string): Entry | undefined { return this.items.find((x) => x.id === id); }
  remove(id: string): Entry | undefined { const e = this.get(id); if (e) this.items = this.items.filter((x) => x !== e); return e; }
  removeSource(src: NotifSource): number { const before = this.items.length; this.items = this.items.filter((x) => x.source !== src); return before - this.items.length; }
  removeWin(winIds: readonly number[]): number { const set = new Set(winIds); const before = this.items.length; this.items = this.items.filter((x) => x.winId === undefined || !set.has(x.winId)); return before - this.items.length; }
  findWin(winId: number): Entry | undefined { return this.items.find((x) => x.winId === winId); }
  /** Biết trang / icon trang muộn (thử lại): đổi tên và icon của mục đang giữ; không có gì đổi → false. */
  setSite(winId: number, host: string, iconKey: string): boolean {
    const e = this.findWin(winId);
    if (!e || (e.site === host && e.iconKey === iconKey)) return false;
    e.via ??= e.app; e.site = host; e.app = siteName(host); e.iconKey = iconKey;
    return true;
  }
  clear(): Entry[] { const all = this.items; this.items = []; return all; }
  size(): number { return this.items.length; }
  /** Bản công khai cho renderer: không có AUMID / id Windows / mã OTP (chỉ cờ hasCode). */
  list(showBody = true, lang: "vi" | "en" = "vi"): IslandNotification[] {
    return this.items.map((e) => {
      const { winId: _w, aumid: _a, code, recvAt: _r, reminder: _m, via: _v, site: _s, ...x } = showBody ? e : { ...discreet(e, lang), body: "" };
      const pub: IslandNotification = x;
      return code ? { ...pub, hasCode: true } : pub;
    });
  }
  /** Che mã OTP đã giữ quá `ttl` (không giữ dữ liệu nhạy cảm lâu hơn cần). Trả số mục đã che. */
  expireCodes(now: number, ttl = CODE_TTL_MS): number {
    let n = 0;
    for (const e of this.items) {
      if (!e.code || now - (e.recvAt ?? e.at) < ttl) continue;
      e.title = maskOtp(e.title, e.code); e.body = maskOtp(e.body, e.code); e.code = undefined; n++;
    }
    return n;
  }
}

export type AccessStatus = "unsupported" | "off" | "starting" | "Allowed" | "Denied" | "Unspecified" | "error";

/**
 * Điểm nghe cho hộp thư (M2): thấy MỌI toast trước khi lọc tắt tiếng/ẩn của island, để "ghi trước, hiển thị sau".
 * Chỉ gọi từ tiến trình đọc thông báo; không đổi hành vi của island khi không ai nghe.
 */
export const notifTap: { add?: (a: WinAdd) => void; gone?: (winIds: number[]) => void; access?: (status: string) => void; exit?: (code: number | null) => void } = {};

let hostRef: ModuleHost | undefined;
export function bindHost(h: ModuleHost) { hostRef = h; }

interface Run {
  ctx: ModuleContext; center: NotificationCenter; proc?: ChildProcessWithoutNullStreams; access: AccessStatus;
  /** Giám sát tiến trình đọc thông báo Windows (chết → chạy lại có backoff); có mặt = phần chép thông báo đang bật. */
  sup?: HelperSupervisor; accessReal?: AccessStatus; wake?: NodeJS.Timeout; unlisten?: () => void;
  missed: MissedTracker; snoozed: Set<NodeJS.Timeout>; codeTimers: Set<NodeJS.Timeout>; offDnd?: () => void;
  /** Hẹn thử tra lại trang web gửi (retrySender). */
  senderTimers: Set<NodeJS.Timeout>;
  /** Mục của thẻ "latest" đang giữ (để chỉ gỡ đúng thẻ của mục đó). */
  latestId?: string;
  publish(): void; announce(e: Entry): void;
}
let run: Run | undefined;

const isMuted = (ctx: ModuleContext, app: string) => fragmentOf(ctx.settings(), notifFragment).mutedApps.some((m) => m.toLowerCase() === app.toLowerCase());
const vipHint = (lang: "vi" | "en") => (lang === "en" ? "Priority message" : "Tin ưu tiên");
const langOf = (ctx: ModuleContext): "vi" | "en" => (ctx.settings().language === "en" ? "en" : "vi");
/** Không làm phiền của island: hẹn giờ tắt thông báo, hoặc module đang giữ DND (tập trung, họp, cuộc gọi). */
const dndNow = (ctx: ModuleContext) => Date.now() < ctx.settings().dndUntil || !!hostRef?.dndRequested();

/** Thêm một thông báo (đã kiểm dữ liệu): đánh dấu ưu tiên, nhận ra mã OTP, báo lên island. */
function ingest(r: Run, n: Omit<Entry, "id" | "vip" | "code" | "recvAt">): Entry {
  const f = fragmentOf(r.ctx.settings(), notifFragment);
  const vip = vipMatch(f.vipList, n) !== undefined || (!!n.via && vipMatch(f.vipList, { app: n.via, title: n.title }) !== undefined);
  const code = detectOtp(`${n.title}\n${n.body}`);
  const e = r.center.add({ ...n, ...(vip ? { vip: true } : {}), ...(code ? { code } : {}), recvAt: Date.now() });
  // Che mã OTP đúng lúc hết hạn (không cần nhịp nền).
  if (code) {
    const t = setTimeout(() => { r.codeTimers.delete(t); if (run === r) tick(r); }, CODE_TTL_MS + 100);
    t.unref?.(); r.codeTimers.add(t);
  }
  // Tra icon trước ở nền để thẻ có ảnh sớm (renderer hỏi lại bằng iconKey).
  // (Thông báo của trang đã có icon của trang; `app` là tên trang, không được ghi thành tên trình duyệt.)
  if (e.aumid && e.via === undefined) { const key = appIcons.register(e.aumid, e.app); if (key) appIcons.warm(key); }
  r.announce(e);
  r.publish();
  return e;
}

/** Đếm "N tin chờ" trên viên thuốc khi Không làm phiền (vượt DND nhưng chỉ là mức 1: không bung). */
function showPending(r: Run) {
  const n = r.missed.pending();
  if (!n) { r.ctx.remove("pending"); return; }
  // createdAt rất cũ: cùng mức 1 thì luôn đứng sau (đồng hồ tập trung / cuộc họp vẫn là hoạt động chính).
  r.ctx.emit({ key: "pending", priority: 1, persistent: true, breakThrough: true, createdAt: 1,
    summary: { icon: "bell", text: pendingText(n, langOf(r.ctx)), tone: "info" }, data: { id: "pending", source: "island" } });
}

/** Mỗi 2 s: theo dõi bật/tắt Không làm phiền (tóm tắt tin lỡ một lần), che mã OTP cũ. */
function tick(r: Run) {
  const on = dndNow(r.ctx);
  const before = r.missed.pending();
  const s = r.missed.observe(on, dndReason(hostRef?.dndOwners() ?? []));
  if (!on) r.ctx.remove("pending");
  let changed = before !== r.missed.pending();
  if (s && fragmentOf(r.ctx.settings(), notifFragment).missedSummary) {
    const { text, sub } = missedText(s, langOf(r.ctx));
    const now = Date.now();
    // key "latest" + data.id: bấm vào thì island mở tab Thông báo (App.tsx: notifOf).
    r.latestId = undefined;
    r.ctx.emit({ key: "latest", priority: 2, persistent: false, createdAt: now, expiresAt: now + 12_000,
      summary: { icon: "bell", text, sub, tone: "info" }, data: { id: "missed", source: "island" } });
  }
  if (r.center.expireCodes(Date.now())) changed = true;
  if (changed) r.publish();
}

/**
 * API cho module khác: đẩy một thông báo lên island. Trả false nếu module "notifications" đang tắt
 * (người dùng không muốn thông báo) hoặc dữ liệu không hợp lệ.
 */
export function pushNotification(n: { app?: string; title: string; body?: string; tone?: IslandNotification["tone"]; /** Nhắc việc người dùng tự đặt: theo cài đặt "Nhắc việc vượt Không làm phiền", hiện lâu hơn và có chuông. */ reminder?: boolean }): IslandNotification | false {
  if (!run) return false;
  const title = clip(n.title, 200), body = clip(n.body, 600);
  if (!title) return false;
  const tone = n.tone && ["info", "done", "warn", "danger"].includes(n.tone) ? n.tone : undefined;
  const e = ingest(run, { source: "island", app: clip(n.app, 80) || "Agent Island", title, body, at: Date.now(), ...(tone ? { tone } : {}), ...(n.reminder ? { reminder: true } : {}) });
  const { code, recvAt: _r, winId: _w, aumid: _a, reminder: _m, via: _v, site: _s, ...pub } = e;
  return code ? { ...pub, hasCode: true } : pub;
}

export function notifList(): IslandNotification[] {
  if (!run) return [];
  return run.center.list(fragmentOf(run.ctx.settings(), notifFragment).showBody && !run.ctx.settings().privacyMode, langOf(run.ctx));
}

export function notifAccess(): { status: AccessStatus; running: boolean; mirror: boolean; count: number } {
  const mirror = !!run && fragmentOf(run.ctx.settings(), notifFragment).mirrorWindows;
  return { status: run ? run.access : process.platform === "win32" ? "off" : "unsupported", running: !!run, mirror, count: run?.center.size() ?? 0 };
}

/** Đóng một thông báo; thông báo Windows cũng bị xóa khỏi trung tâm thông báo của Windows. */
export function notifDismiss(id: string): boolean {
  if (!run) return false;
  const e = run.center.remove(id);
  if (!e) return false;
  if (e.winId !== undefined) removeWin(e.winId);
  run.ctx.remove("latest");
  run.publish();
  return true;
}

/** Đóng tất cả thông báo ISLAND đang hiện (chỉ xóa đúng những toast mình đã chép, không xóa hết trung tâm Windows). */
export function notifClear(): number {
  if (!run) return 0;
  const all = run.center.clear();
  for (const e of all) if (e.winId !== undefined) removeWin(e.winId);
  run.ctx.remove("latest");
  // Đã xem và xóa hết: không còn "tin chờ" của đợt Không làm phiền này.
  run.missed.clearCount();
  showPending(run);
  run.publish();
  return all.length;
}

/**
 * "Nhắc lại sau 15 phút": bỏ khỏi island (toast Windows giữ nguyên trong trung tâm thông báo), 15 phút sau
 * hiện lại như tin mới. Chỉ trong bộ nhớ; tắt module / tắt app là mất. Tối đa 50 tin đang hẹn.
 */
export function notifSnooze(id: string, minutes = SNOOZE_MIN): boolean {
  const r = run;
  if (!r || r.snoozed.size >= MAX_ITEMS) return false;
  const e = r.center.remove(id);
  if (!e) return false;
  const { id: _id, ...rest } = e;
  const timer = setTimeout(() => {
    r.snoozed.delete(timer);
    if (run !== r) return;
    // Mã OTP quá hạn thì bản hiện lại đã bị che (ingest dò lại mã từ chữ, chữ đã che thì không còn mã).
    const { code, recvAt, vip: _v, ...again } = rest;
    const stale = !!code && Date.now() - (recvAt ?? rest.at) >= CODE_TTL_MS;
    ingest(r, { ...again, ...(stale ? { title: maskOtp(again.title, code), body: maskOtp(again.body, code) } : {}), at: Date.now() });
  }, minutes * 60_000);
  r.snoozed.add(timer);
  r.ctx.remove("latest");
  r.publish();
  return true;
}

/** Mã OTP của một thông báo (để main chép vào clipboard; không bao giờ gửi xuống renderer). */
export function notifCode(id: string): string | undefined {
  return run?.center.get(id)?.code;
}

/**
 * Người dùng đã NHẤP vào thông báo trên island = đã đọc: mục tương ứng trong hộp thư đánh dấu đã đọc và popup đóng.
 * Khác `notifDismiss`: không gỡ toast khỏi trung tâm thông báo Windows, không xóa khỏi danh sách island.
 */
export function notifAck(id: string): boolean {
  const r = run;
  const e = r?.center.get(id);
  if (!r || !e) return false;
  if (e.winId !== undefined) { try { notifTap.gone?.([e.winId]); } catch { /* hộp thư lỗi không được làm hỏng island */ } }
  r.ctx.remove("latest");
  r.publish();
  return true;
}

/** Mở app đã gửi thông báo (Windows không cho bấm nút / trả lời thay). spawn mảng tham số, không qua shell. */
export function notifOpen(id: string): boolean {
  const e = run?.center.get(id);
  if (!e || !validAumid(e.aumid) || process.platform !== "win32") return false;
  const p = spawn("explorer.exe", [`shell:AppsFolder\\${e.aumid}`], { windowsHide: true, detached: true, stdio: "ignore" });
  p.on("error", () => { /* bỏ qua */ });
  p.unref();
  return true;
}

const selfRemoved = createSelfRemoved();
/** Gỡ toast Windows do chính island đóng; ghi nhớ để `gone` kèm theo không bị tính là "đã đọc" ở hộp thư. */
function removeWin(winId: number) { selfRemoved.mark(winId); writeCmd(`remove:${winId}`); }

function writeCmd(c: string) {
  const p = run?.proc;
  if (p && !p.stdin.destroyed && p.exitCode === null) p.stdin.write(c + "\n");
}

/** Trạng thái hiển thị theo giám sát: đang chạy → trạng thái quyền thật; đang chạy lại → "starting"; bỏ cuộc → "error". */
export function accessForPhase(phase: string, real: AccessStatus | undefined, prev: AccessStatus): AccessStatus {
  if (phase === "running") return real ?? prev;
  if (phase === "starting" || phase === "recovering") return "starting";
  if (phase === "failed") return "error";
  return prev;
}

/** Cơ sở dữ liệu có thể chưa kịp ghi lúc tiến trình đọc đã thấy toast: thử lại đúng một lần sau ngần này (ms). */
export const WEB_RETRY_MS = 500;

/**
 * Bổ sung trang web gửi (và AUMID khi thiếu) cho một thông báo vừa chép, kèm khóa icon của trang. Đọc đồng bộ, vài ms,
 * không chặn việc nhận tin; `missed` = cần tra mà chưa thấy bản ghi.
 */
function withSender(a: WinAdd): { add: WinAdd; siteKey?: string; missed: boolean } {
  const { tail: _t, ...add } = a;
  if (!needsSenderRow(a) || isSelfToast(a.aumid, a.app)) return { add, missed: false };
  const row = winSenderDb.read(a.winId);
  const r = resolveWebSender(a, row);
  const png = r.icon ? winSenderDb.icon(r.icon) : undefined;
  return {
    add: { ...add, ...(r.aumid ? { aumid: r.aumid } : {}), ...(r.site ? { site: r.site } : {}), ...(r.aumid !== a.aumid && a.idAumid === undefined ? { idAumid: a.aumid ?? "" } : {}) },
    ...(r.site ? { siteKey: appIcons.site(r.site, png) } : {}),
    missed: !row,
  };
}

/**
 * Trang biết muộn: sửa mục đang giữ. Luật tắt tiếng / chặn khi tập trung theo trang áp dụng lại cho tin mới
 * (lượt đầu chưa biết trang nên mục đã lỡ hiện: gỡ cả mục lẫn thẻ).
 */
function applySite(r: Run, a: WinAdd, host: string, siteKey: string) {
  const e = r.center.findWin(a.winId);
  if (!e) return;
  const name = siteName(host);
  if (!a.replay && (isMuted(r.ctx, name) || suppressFocusNotification([a.app, a.aumid ?? "", name]))) {
    r.center.remove(e.id);
    if (r.latestId === e.id) r.ctx.remove("latest");
    r.publish();
  } else if (r.center.setSite(a.winId, host, siteKey)) r.publish();
}

/** Thử lại một lần: biết thêm trang / AUMID thì phát lại cho hộp thư (nhập lũy đẳng); trang hoặc icon mới thì sửa mục đang giữ. */
function retrySender(r: Run, a: WinAdd, before: WinAdd) {
  const t = setTimeout(() => {
    r.senderTimers.delete(t);
    if (run !== r) return;
    const { add, siteKey, missed } = withSender(a);
    if (missed) return;
    if (add.site !== before.site || add.aumid !== before.aumid) { try { notifTap.add?.({ ...add, replay: true }); } catch { /* hộp thư lỗi không được làm hỏng island */ } }
    if (add.site && siteKey) applySite(r, add, add.site, siteKey);
  }, WEB_RETRY_MS);
  t.unref?.(); r.senderTimers.add(t);
}

function startMirror(r: Run) {
  if (process.platform !== "win32") { r.access = "unsupported"; return; }
  r.access = "starting";
  let recovered = false; // đã từng chết và được chạy lại: lần "ready" kế tiếp cần phát lại toast để bù những gì lỡ trong lúc chết
  r.sup = createHelperSupervisor({
    start: (h) => {
      const proc = spawnPs(writeScript("notifications.ps1", WIN_PROBE), (line) => {
        if (run !== r || r.proc !== proc) return;
        const m = parseWinLine(line);
        if (!m) return;
        h.ready();
        if ("access" in m) {
          notifTap.access?.(m.access);
          r.accessReal = (["Allowed", "Denied", "Unspecified"].includes(m.access) ? m.access : "error") as AccessStatus;
          r.access = r.sup?.info().phase === "running" ? r.accessReal : r.access;
          r.publish();
          if (recovered) { recovered = false; notifResync(); }
          return;
        }
        if ("gone" in m) { const byUser = selfRemoved.filterGone(m.gone); if (byUser.length) notifTap.gone?.(byUser); if (r.center.removeWin(m.gone)) r.publish(); return; }
        if ("icon" in m) { appIcons.prime(m.icon.aumid, m.icon); return; }
        const { add: a, siteKey, missed } = withSender(m.add);
        const site = a.site ? siteName(a.site) : undefined;
        // Trước notifTap: hộp thư cần tên đúng chữ hoa của app ngay khi dựng danh sách. Tên của sender theo trang
        // ("www.facebook.com") không phải tên trình duyệt nên không ghi lại.
        if (a.aumid) appIcons.register(a.aumid, a.site ? undefined : a.app);
        try { notifTap.add?.(a); } catch { /* hộp thư lỗi không được làm hỏng island */ }
        if (missed) retrySender(r, m.add, a);
        if (a.replay) return; // phát lại để bù tin: chỉ hộp thư nhận, island không báo lại
        if (isMuted(r.ctx, a.app) || (site && isMuted(r.ctx, site))) return;
        // Đang tập trung và ứng dụng nằm trong danh sách chặn: chỉ không hiện trên island (hộp thư đã nhận ở trên nên không mất tin).
        if (suppressFocusNotification([a.app, a.aumid ?? "", ...(site ? [site] : [])])) return;
        ingest(r, { source: "windows", app: site ?? a.app, title: a.title || site || a.app, body: a.title ? a.body : "", at: a.at, winId: a.winId, ...(a.aumid ? { aumid: a.aumid } : {}), ...(site ? { via: a.app, site: a.site, iconKey: siteKey } : {}) });
      });
      r.proc = proc;
      // Tiết kiệm pin: báo tiến trình đọc để nó giãn nhịp (≤ 1 s); đổi trạng thái pin thì báo lại.
      const sendEco = (on: boolean) => { try { if (!proc.stdin.destroyed && proc.exitCode === null) proc.stdin.write(`eco:${on ? 1 : 0}\n`); } catch { /* tiến trình đang thoát */ } };
      sendEco(isPowerSaving());
      const unEco = onPowerSaving(sendEco);
      proc.on("exit", unEco);
      proc.on("exit", (code) => {
        if (run !== r || r.proc !== proc) return; // tắt chủ động (notifSync/stop) không phải "chết"
        r.proc = undefined;
        notifTap.exit?.(code);
        recovered = true;
        h.died(`mã ${code ?? "?"}`);
      });
      proc.on("error", (e) => { if (run === r) h.died(`lỗi: ${e.message}`); });
      return { stop: () => { unEco(); try { proc.kill(); } catch { /* đã thoát */ } } };
    },
    backoff: { baseMs: 1000, maxMs: 30_000 },
    maxAttempts: 8,
    log: (m) => r.ctx.log(`[notifications] ${m}`),
    onState: (info) => {
      if (run !== r) return;
      r.access = accessForPhase(info.phase, r.accessReal, r.access);
      r.publish();
      if (info.phase === "failed") {
        // Chạy lại mãi không được: báo lỗi module (⚠), thông báo nội bộ dừng theo; ModuleHost dựng lại cả module sau, giãn cách dài hơn.
        const err = new Error(`Tiến trình đọc thông báo Windows liên tục thoát (${info.lastReason ?? "không rõ"}); đã ngừng thử lại`);
        if (hostRef) { hostRef.fail("notifications", err, true); hostRef.onChange(); } else r.ctx.log(err.message);
      }
    },
  });
  r.sup.start();
}

/** Bảo tiến trình đọc phát lại toàn bộ toast đang nằm trong Action Center (sau khi dậy/mở khóa) để hộp thư bù tin đã lỡ. */
export function notifResync(): boolean {
  const p = run?.proc;
  if (!p || p.stdin.destroyed || p.exitCode !== null) return false;
  p.stdin.write("resync\n");
  return true;
}

/** Đồng bộ phần chép thông báo Windows với cài đặt (gọi khi settings đổi). */
export function notifSync(): void {
  const r = run;
  if (!r) return;
  const want = fragmentOf(r.ctx.settings(), notifFragment).mirrorWindows;
  if (want && !r.sup) { startMirror(r); r.publish(); }
  if (!want && r.sup) { const sup = r.sup; r.sup = undefined; r.proc = undefined; r.accessReal = undefined; sup.stop(); r.access = "off"; notifTap.access?.("off"); r.center.removeSource("windows"); r.publish(); }
}

export const mainModule: MainModule | null = {
  id: "notifications",
  requiredPermissions: ["Chép thông báo Windows (tùy chọn): Cài đặt Windows › Quyền riêng tư › Thông báo › cho phép ứng dụng truy cập thông báo"],
  start(ctx: ModuleContext) {
    const center = new NotificationCenter();
    const r: Run = {
      ctx, center, access: "off", missed: new MissedTracker(), snoozed: new Set(), codeTimers: new Set(), senderTimers: new Set(),
      publish: () => { if (run === r) ctx.setData({ items: notifList(), access: r.access, pending: r.missed.pending() }); },
      announce: (e) => {
        const s = ctx.settings();
        const f = fragmentOf(s, notifFragment);
        const vip = !!e.vip && f.vipBreakDnd;
        // Đang họp / tập trung (module giữ DND, island coi như riêng tư): tin ưu tiên chỉ hiện tên app.
        // Nhắc việc của chính mình thì phiên tập trung không che; cuộc gọi/họp (có thể đang chia sẻ màn hình) vẫn che.
        const rem = !!e.reminder && f.remindersBreakDnd;
        const hideBody = !f.showBody || s.privacyMode || (e.reminder ? (hostRef?.dndOwners() ?? []).some((o) => o === "calls" || o === "calendar") : !!hostRef?.dndRequested());
        const shown = hideBody ? discreet(e, langOf(ctx)) : e;
        // Không làm phiền: tin thường chỉ được đếm ("N tin chờ" + tóm tắt khi hết); tin ưu tiên vẫn bung.
        if (dndNow(ctx)) {
          r.missed.observe(true, dndReason(hostRef?.dndOwners() ?? []));
          if (!rem) { r.missed.record(shown.app); showPending(r); }
          if (!vip && !rem) return;
        }
        if (e.reminder) ctx.chime("done");
        const now = Date.now();
        r.latestId = e.id;
        ctx.emit({ key: "latest", priority: 2, persistent: false, createdAt: now, expiresAt: now + (e.reminder ? 30_000 : vip ? 10_000 : 6000),
          ...(vip || rem ? { breakThrough: true } : {}),
          // Người gửi là tiêu đề, tên app đi riêng (nhãn nhỏ), dòng phụ chỉ là xem trước. Ẩn nội dung: chỉ tên app và icon.
          summary: { icon: "bell", text: hideBody ? shown.app || (langOf(ctx) === "en" ? "Notification" : "Thông báo") : e.title, sub: hideBody ? (vip ? vipHint(langOf(ctx)) : undefined) : e.body.split("\n")[0] || undefined, tone: e.tone ?? (vip ? "wait" : "info"),
            ...(!hideBody && e.app && e.app !== e.title ? { source: e.app } : {}), ...(shown.iconKey ? { iconKey: shown.iconKey } : {}) },
          data: { id: e.id, source: e.source, ...(e.code ? { hasCode: true } : {}) } });
      },
    };
    run = r;
    if (fragmentOf(ctx.settings(), notifFragment).mirrorWindows) startMirror(r);
    // Cài đặt đổi → áp dụng ngay (A8-06, thay vòng 2 s). Hẹn thêm một lần đúng lúc hết Không làm phiền;
    // phần còn lại (DND do module khác giữ, mã hết hạn) chỉ cần nhịp nền thưa.
    const sync = () => {
      if (run !== r) return;
      notifSync(); tick(r); r.publish(); // "Hiện nội dung" / chế độ riêng tư đổi: vẽ lại danh sách ngay
      if (r.wake) { clearTimeout(r.wake); r.wake = undefined; }
      const until = ctx.settings().dndUntil;
      if (until > Date.now()) { r.wake = setTimeout(sync, Math.min(until - Date.now() + 50, 2 ** 31 - 1)); r.wake.unref?.(); }
    };
    settingsListeners.add(sync);
    r.unlisten = () => { settingsListeners.delete(sync); };
    // Module khác giữ/nhả DND (tập trung, họp, cuộc gọi): host báo bằng sự kiện, không còn nhịp nền 2 s/10 s (A8-06).
    r.offDnd = hostRef?.onDndChange(() => { if (run === r) tick(r); });
    sync();
    r.publish();
  },
  stop() {
    const r = run; run = undefined;
    if (!r) return;
    r.offDnd?.();
    for (const t of r.codeTimers) clearTimeout(t);
    r.codeTimers.clear();
    for (const t of r.senderTimers) clearTimeout(t);
    r.senderTimers.clear();
    if (r.wake) clearTimeout(r.wake);
    r.unlisten?.();
    for (const t of r.snoozed) clearTimeout(t);
    r.snoozed.clear();
    const sup = r.sup; r.sup = undefined; r.proc = undefined; sup?.stop(); // dừng giám sát (kèm kill tiến trình) trước khi xóa trung tâm
    r.center.clear();
  },
};
