import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { MediaCap, MediaSessionBrief, MediaStateExt } from "../../core/ent-types";
import { nextAnchor, skipSleep, type TimelineAnchor } from "../../core/media-timeline";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { join } from "node:path";
import { DATA_DIR } from "../paths";
import { nativeProbeExe } from "../profiles/native-probe";
import { MEDIA_CS, winrtRefs } from "./media-native";
import { spawnLines, spawnPs, writeScript } from "./ps";
import { isPowerSaving, onPowerSaving } from "../power";

/**
 * Media qua System Media Transport Controls (WinRT) cho mọi trình phát, gồm cả trình duyệt.
 * Tiến trình PowerShell thường trú: sự kiện SMTC đánh thức ngay, kèm nhịp đọc dự phòng 1,5 s; chỉ in khi có thay đổi.
 * M5: liệt kê MỌI phiên (GetSessions), chọn phiên chính (ghim > đang phát gần nhất > phiên hệ thống > đã phát gần nhất),
 * `caps` thật từ GetPlaybackInfo().Controls, id ổn định = FNV-1a 32 bit của SourceAppUserModelId (xem mediaSessionId).
 * Lệnh qua stdin: toggle | next | prev | shuffle:1|0 | repeat:off|all|one | seek:<giây> | select:<id> (rỗng = bỏ ghim) | auto:1|0 | eco:1|0.
 * Điều khiển chỉ qua API SMTC của đúng phiên chính, KHÔNG giả lập phím vào cửa sổ khác.
 * Ảnh bìa: đọc Thumbnail của phiên chính (khi đổi bài), gửi dạng data URL. macOS chưa làm.
 * Tiết kiệm pin: lệnh "eco:1" giãn nhịp đọc còn 4 s/lần ("eco:0" trả về 1,5 s); lệnh điều khiển vẫn xử lý ngay.
 *
 * Giao thức dòng JSON (PowerShell → app), mỗi dòng một đối tượng:
 *   { none: true }                                  không còn phiên nào
 *   { primary, pinned, sessions: [{ id, app, title, artist, status, pos, dur, upd, rate, mask, sys, ps, lp }] }
 *   { art: "data:image/...", key }                  ảnh bìa của phiên chính (key = app|title|artist)
 * `mask` là bit điều khiển thô (MEDIA_CAP_BITS), `sys` = phiên hệ thống (GetCurrentSession), `ps` = mốc bắt đầu Playing (ms),
 * `lp` = lần cuối thấy Playing (ms). Việc chọn phiên chính nằm ở script (để lệnh áp ngay đúng phiên); TS có bản thuần
 * pickPrimary giống hệt luật đó làm dự phòng và để test.
 * `pos`/`dur` = giây tính từ StartTime; `upd` = LastUpdatedTime (ms, 0 = chưa từng ghi); `rate` = PlaybackRate. Script chỉ gửi ảnh chụp
 * THÔ; vị trí đang phát do TS tính (core/media-timeline.ts). Dòng mới được in khi ảnh chụp của phiên chính đổi.
 */
export const MEDIA_SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$null=[Windows.Media.MediaPlaybackAutoRepeatMode,Windows.Media,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
Add-Type -TypeDefinition 'using System;using System.Threading;using System.Collections.Concurrent;public static class In{public static ConcurrentQueue<string> Q=new ConcurrentQueue<string>();public static volatile bool Closed;public static AutoResetEvent E=new AutoResetEvent(false);public static volatile bool Sess=true;public static volatile bool Props;public static void OnSess(object a,object b){Sess=true;E.Set();}public static void OnProps(object a,object b){Props=true;E.Set();}public static void OnPlay(object a,object b){E.Set();}public static void Hook(Type t,object o,string ev,string h){try{var m=t.GetMethod("add_"+ev);m.Invoke(o,new object[]{Delegate.CreateDelegate(m.GetParameters()[0].ParameterType,typeof(In).GetMethod(h))});}catch{}}public static void Start(){var t=new Thread(()=>{string l;while((l=Console.In.ReadLine())!=null){Q.Enqueue(l);E.Set();}Closed=true;E.Set();});t.IsBackground=true;t.Start();}}'
[In]::Start()
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1'})[0]
function Await($op,$t){$n=$asTask.MakeGenericMethod($t).Invoke($null,@($op));if(-not $n.Wait(4000)){return $null};$n.Result}
# PowerShell 5.1 chỉ thấy giao diện được ép kiểu; gọi qua reflection để CLR tự QueryInterface sang IInputStream.
$asStream=[System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead',[type[]]@([Windows.Storage.Streams.IInputStream]))
function Art($p){
  try{
    if(-not $p.Thumbnail){ return '' }
    $rs=Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if(-not $rs){ return '' }
    $st=$asStream.Invoke($null,@($rs))
    $ms=New-Object System.IO.MemoryStream; $st.CopyTo($ms); $st.Dispose()
    if($ms.Length -le 16 -or $ms.Length -gt 1500000){ return '' }
    $b=$ms.ToArray()
    # Nhãn ContentType hay sai (PNG ghi là JPEG): nhận dạng theo byte đầu.
    $ct = if($b[0] -eq 0x89 -and $b[1] -eq 0x50){'image/png'} elseif($b[0] -eq 0xFF -and $b[1] -eq 0xD8){'image/jpeg'} elseif($b[0] -eq 0x47 -and $b[1] -eq 0x49){'image/gif'} elseif($b[0] -eq 0x52 -and $b[8] -eq 0x57){'image/webp'} elseif($b[0] -eq 0x42 -and $b[1] -eq 0x4D){'image/bmp'} else {''}
    if(-not $ct){ return '' }
    return 'data:'+$ct+';base64,'+[Convert]::ToBase64String($b)
  } catch { return '' }
}
# Id ổn định của phiên: FNV-1a 32 bit trên các đơn vị UTF-16 của SourceAppUserModelId (khớp mediaSessionId bên TS).
function Fnv($s){ $h=[uint64]2166136261; foreach($ch in $s.ToCharArray()){ $h=(($h -bxor [uint64][int]$ch) * [uint64]16777619) -band [uint64]4294967295 }; return ('{0:x8}' -f [uint32]$h) }
# Bit điều khiển thô (khớp MEDIA_CAP_BITS): 1 play, 2 pause, 4 toggle, 8 next, 16 prev, 32 seek, 64 shuffle, 128 repeat.
function Mask($inf){ $c=$inf.Controls; $k=0
  if($c.IsPlayEnabled){$k+=1}; if($c.IsPauseEnabled){$k+=2}; if($c.IsPlayPauseToggleEnabled){$k+=4}; if($c.IsNextEnabled){$k+=8}
  if($c.IsPreviousEnabled){$k+=16}; if($c.IsPlaybackPositionEnabled){$k+=32}; if($c.IsShuffleEnabled){$k+=64}; if($c.IsRepeatEnabled){$k+=128}
  return $k }
# Chọn phiên chính (khớp pickPrimary bên TS): ghim > Playing bắt đầu gần nhất (hòa: phiên hệ thống) > phiên hệ thống > đã phát gần nhất > cuối danh sách.
function Pick($list,$pin,$auto){
  if($pin){ foreach($e in $list){ if($e.id -eq $pin){ return $e } } }
  $best=$null
  if($auto){
    foreach($e in $list){ if($e.status -eq 'Playing'){ if(-not $best -or $e.ps -gt $best.ps -or ($e.ps -eq $best.ps -and $e.sys -and -not $best.sys)){ $best=$e } } }
    if($best){ return $best }
  }
  foreach($e in $list){ if($e.sys){ return $e } }
  foreach($e in $list){ if($e.lp -gt 0 -and (-not $best -or $e.lp -gt $best.lp)){ $best=$e } }
  if($best){ return $best }
  if($list.Count -gt 0){ return $list[$list.Count-1] }
  return $null
}
$m=Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
# Windows báo ngay khi có phiên mới / đổi bài / phát-dừng: sự kiện chỉ đánh thức vòng lặp, nhịp hỏi bên dưới là dự phòng nếu không gắn được.
$tMgr=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]; $tSes=[Windows.Media.Control.GlobalSystemMediaTransportControlsSession]; $held=@()
if($m){ [In]::Hook($tMgr,$m,'SessionsChanged','OnSess'); [In]::Hook($tMgr,$m,'CurrentSessionChanged','OnPlay') }
$last=''; $artKey=''; $artTry=0; $artLast=''; $eco=$false
$quiet=0; $pinned=''; $auto=$true; $since=@{}; $lastPlay=@{}; $curS=$null
while($true){
  # App đã thoát (stdin đóng, kể cả khi bị kill): tự thoát, không để tiến trình mồ côi.
  if([In]::Closed){ exit }
  $cmd=$null; $acted=$false
  while([In]::Q.TryDequeue([ref]$cmd)){
    if($cmd -like 'eco:*'){ $eco=($cmd -eq 'eco:1'); continue }
    if($cmd -like 'auto:*'){ $auto=($cmd -ne 'auto:0'); $last=''; continue }
    if($cmd -like 'select:*'){ $pinned=$cmd.Substring(7).Trim(); $last=''; continue }
    $s=$curS; if(-not $s){ $s=$m.GetCurrentSession() }
    if($s){
      $acted=$true
      if($cmd -like 'seek:*'){ $sec=0.0; if([double]::TryParse($cmd.Substring(5),[Globalization.NumberStyles]::Float,[Globalization.CultureInfo]::InvariantCulture,[ref]$sec)){ [void]$s.TryChangePlaybackPositionAsync($s.GetTimelineProperties().StartTime.Ticks+[long]($sec*10000000)) } }
      else { switch($cmd){
        'toggle'{
          $inf=$s.GetPlaybackInfo(); $c=$inf.Controls
          if($c.IsPlayPauseToggleEnabled){ [void]$s.TryTogglePlayPauseAsync() }
          elseif([string]$inf.PlaybackStatus -eq 'Playing' -and $c.IsPauseEnabled){ [void]$s.TryPauseAsync() }
          elseif($c.IsPlayEnabled){ [void]$s.TryPlayAsync() }
          else { [void]$s.TryTogglePlayPauseAsync() } }
        'shuffle:1'{[void]$s.TryChangeShuffleActiveAsync($true)}
        'shuffle:0'{[void]$s.TryChangeShuffleActiveAsync($false)}
        'repeat:off'{[void]$s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]::None)}
        'repeat:all'{[void]$s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]::List)}
        'repeat:one'{[void]$s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]::Track)}
        'next'{[void]$s.TrySkipNextAsync()}
        'prev'{[void]$s.TrySkipPreviousAsync()} } }
    }
  }
  # Vừa điều khiển: đợi trình phát cập nhật rồi gửi trạng thái mới ngay (không chờ hết chu kỳ).
  if($acted){ Start-Sleep -Milliseconds 220; $last='' }
  if([In]::Sess){
    [In]::Sess=$false; $held=@($m.GetSessions())
    foreach($x in $held){ [In]::Hook($tSes,$x,'MediaPropertiesChanged','OnProps'); [In]::Hook($tSes,$x,'PlaybackInfoChanged','OnPlay') }
  }
  # Thông tin bài vừa đổi: đọc lại ảnh bìa (trình duyệt thường gửi tên trước, ảnh sau).
  if([In]::Props){ [In]::Props=$false; $artTry=0 }
  $nowMs=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $sys=$m.GetCurrentSession(); $sysApp=''; if($sys){ $sysApp=$sys.SourceAppUserModelId }
  $list=New-Object System.Collections.ArrayList; $seen=@{}
  foreach($x in $m.GetSessions()){
    $app=[string]$x.SourceAppUserModelId; $id=Fnv $app; $base=$id; $n=0
    while($seen.ContainsKey($id)){ $n++; $id=$base+'-'+$n }
    $seen[$id]=1
    $inf=$x.GetPlaybackInfo(); $st=[string]$inf.PlaybackStatus; $tl=$x.GetTimelineProperties()
    if($st -eq 'Playing'){ if(-not $since.ContainsKey($id) -or $since[$id] -eq 0){ $since[$id]=$nowMs }; $lastPlay[$id]=$nowMs } else { $since[$id]=0 }
    $pr=Await ($x.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $ti=''; $ar=''; if($pr){ $ti=[string]$pr.Title; $ar=[string]$pr.Artist }
    $lpv=0; if($lastPlay.ContainsKey($id)){ $lpv=$lastPlay[$id] }
    # Position là ảnh chụp tại LastUpdatedTime (không tự chạy): gửi cả hai cùng tốc độ để TS tính.
    $pos=[Math]::Round(($tl.Position-$tl.StartTime).TotalSeconds,3); $upd=[Math]::Max([long]0,[long]$tl.LastUpdatedTime.ToUnixTimeMilliseconds())
    $rate=1.0; if($null -ne $inf.PlaybackRate){ $rate=[double]$inf.PlaybackRate }
    [void]$list.Add([pscustomobject]@{id=$id;app=$app;title=$ti;artist=$ar;status=$st;pos=$pos;dur=[int]($tl.EndTime-$tl.StartTime).TotalSeconds;upd=$upd;rate=$rate;mask=(Mask $inf);shuf=[bool]$inf.IsShuffleActive;rep=[string]$inf.AutoRepeatMode;sys=($app -eq $sysApp);ps=[long]$since[$id];lp=[long]$lpv;obj=$x;props=$pr})
  }
  foreach($k in @($since.Keys)){ if(-not $seen.ContainsKey($k)){ $since.Remove($k); $lastPlay.Remove($k) } }
  # Phiên được ghim đã biến mất: bỏ ghim.
  if($pinned -and -not $seen.ContainsKey($pinned)){ $pinned=''; $last='' }
  $prim=Pick $list $pinned $auto
  $curS=$null; if($prim){ $curS=$prim.obj }
  if($prim -and -not $prim.props){ Start-Sleep -Milliseconds 250; continue }
  if($prim){
    $sess=@(); foreach($e in $list){ $sess+=,@{id=$e.id;app=$e.app;title=$e.title;artist=$e.artist;status=$e.status;pos=$e.pos;dur=$e.dur;upd=$e.upd;rate=$e.rate;mask=$e.mask;shuf=$e.shuf;rep=$e.rep;sys=[int]$e.sys;ps=$e.ps;lp=$e.lp} }
    $o=@{primary=$prim.id;pinned=[bool]($pinned -and $pinned -eq $prim.id);sessions=$sess}
  } else { $o=@{none=$true} }
  if($prim){ $key=($prim.id,$prim.title,$prim.artist,$prim.status,$prim.pos,$prim.upd,$prim.rate,$prim.dur,$pinned,$auto,(($list|%{$_.id+':'+$_.title+':'+$_.artist+':'+$_.status+':'+$_.mask+':'+$_.shuf+':'+$_.rep}) -join ';')) -join '|' } else { $key='none' }
  if($key -ne $last){ $last=$key; [Console]::Out.WriteLine(($o|ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
  # Ảnh bìa đọc SAU khi đã gửi tên bài (ảnh chậm không giữ chân tên bài). Chưa có ảnh thì thử lại dồn dập vài lần rồi thưa dần.
  $artWait=$false
  if($prim){
    $tk=($prim.app,$prim.title,$prim.artist) -join '|'
    if($tk -ne $artKey){ $artKey=$tk; $artTry=0; $artLast='' }
    if($artTry -ge 0 -and $artTry -lt 12){
      $artTry++
      $a=Art $prim.props
      if($a){ $artTry=-1; if($a -ne $artLast){ $artLast=$a; [Console]::Out.WriteLine((@{art=$a;key=$tk}|ConvertTo-Json -Compress)); [Console]::Out.Flush() } }
      elseif($artTry -le 8){ $artWait=$true }
    }
  }
  # Ngủ tới khi hết nhịp hoặc có lệnh: lệnh mới (phát/tạm dừng/tua) được xử lý gần như tức thì.
  # Nhịp thích ứng: đang phát 1,5 s; không có gì phát quá 30 s thì 3 s (nhẹ CPU khi nghỉ; lệnh điều khiển vẫn xử lý ngay); tiết kiệm pin 4 s.
  $anyPlay=$false; foreach($e in $list){ if($e.status -eq 'Playing'){ $anyPlay=$true; break } }
  if($anyPlay){ $quiet=0 } else { $quiet++ }
  $nap=15; if($quiet -gt 20){ $nap=30 }; if($eco -and $nap -lt 40){ $nap=40 }
  if($artWait){ $nap=2 }
  if([In]::Q.IsEmpty -and -not [In]::Closed){
    # Gộp loạt sự kiện dồn dập: chờ 40 ms rồi mới đọc (lệnh điều khiển thì xử lý ngay).
    if([In]::E.WaitOne($nap*100) -and [In]::Q.IsEmpty){ Start-Sleep -Milliseconds 40; [void][In]::E.Reset() }
  }
}
`;

// ---------------------------------------------------------------- Kiểu + hàm thuần (test được, không đụng PowerShell)

export interface MediaState extends MediaStateExt { app: string; title: string; artist: string; status: string; pos: number; dur: number; at: number; art?: string }

/** Bit điều khiển thô script gửi lên (`mask`) → MediaCap. */
export const MEDIA_CAP_BITS = { play: 1, pause: 2, toggle: 4, next: 8, prev: 16, seek: 32, shuffle: 64, repeat: 128 } as const;

/**
 * caps thật từ bit điều khiển SMTC. `toggle` bật khi phiên cho phép bất kỳ cách đổi phát/dừng nào
 * (nút phát/dừng luôn có đường thực hiện: toggle, hoặc pause/play riêng). "like" không có trong SMTC nên không bao giờ xuất hiện.
 */
export function capsFromMask(mask: unknown): MediaCap[] {
  const k = typeof mask === "number" && Number.isFinite(mask) ? Math.trunc(mask) & 255 : 0;
  const has = (b: number) => (k & b) !== 0;
  const caps: MediaCap[] = [];
  if (has(MEDIA_CAP_BITS.play)) caps.push("play");
  if (has(MEDIA_CAP_BITS.pause)) caps.push("pause");
  if (has(MEDIA_CAP_BITS.toggle | MEDIA_CAP_BITS.play | MEDIA_CAP_BITS.pause)) caps.push("toggle");
  if (has(MEDIA_CAP_BITS.next)) caps.push("next");
  if (has(MEDIA_CAP_BITS.prev)) caps.push("prev");
  if (has(MEDIA_CAP_BITS.seek)) caps.push("seek");
  if (has(MEDIA_CAP_BITS.shuffle)) caps.push("shuffle");
  if (has(MEDIA_CAP_BITS.repeat)) caps.push("repeat");
  return caps;
}

/** Id phiên ổn định: FNV-1a 32 bit trên đơn vị UTF-16 của SourceAppUserModelId → 8 ký tự hex (script PowerShell tính y hệt). */
export function mediaSessionId(appUserModelId: string): string {
  let h = 2166136261;
  for (let i = 0; i < appUserModelId.length; i++) h = Math.imul(h ^ appUserModelId.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** Phiên SMTC sau khi parse (trường thô; MediaSessionBrief là bản rút gọn gửi giao diện). */
export interface MediaSessionRaw {
  id: string;
  rawApp: string;
  app: string;
  title: string;
  artist: string;
  status: string;
  pos: number;
  dur: number;
  /** LastUpdatedTime (ms) của timeline; thiếu/0 = chưa từng ghi. */
  upd?: number;
  /** PlaybackRate; thiếu = 1. */
  rate?: number;
  caps: MediaCap[];
  shuffle?: boolean;
  repeat?: "off" | "all" | "one";
  /** Phiên hệ thống chọn (GetCurrentSession). */
  sys: boolean;
  /** Mốc (ms) phiên bắt đầu Playing lần gần nhất; 0 nếu không đang phát. */
  playingSince: number;
  /** Lần cuối thấy Playing (ms); 0 nếu chưa từng. */
  lastPlayedAt: number;
}
export type PickableSession = Pick<MediaSessionRaw, "id" | "status" | "sys" | "playingSince" | "lastPlayedAt">;

/**
 * Chọn phiên chính. Thứ tự:
 *  1. phiên người dùng ghim (`pinnedId`) nếu còn tồn tại;
 *  2. (khi `auto`) phiên đang Playing bắt đầu gần nhất; hòa thì ưu tiên phiên hệ thống, rồi phiên đứng trước;
 *  3. phiên hệ thống (GetCurrentSession);
 *  4. phiên có lần phát cuối gần nhất;
 *  5. phiên cuối danh sách.
 * Ghim đã biến mất thì coi như không ghim. `auto=false`: bỏ bước 2 (chỉ theo phiên hệ thống chọn).
 */
export function pickPrimary<T extends PickableSession>(sessions: readonly T[], pinnedId?: string | null, auto = true): T | undefined {
  if (!sessions.length) return undefined;
  if (pinnedId) { const p = sessions.find((s) => s.id === pinnedId); if (p) return p; }
  if (auto) {
    let best: T | undefined;
    for (const s of sessions) {
      if (s.status !== "Playing") continue;
      if (!best || s.playingSince > best.playingSince || (s.playingSince === best.playingSince && s.sys && !best.sys)) best = s;
    }
    if (best) return best;
  }
  const sys = sessions.find((s) => s.sys);
  if (sys) return sys;
  let recent: T | undefined;
  for (const s of sessions) if (s.lastPlayedAt > 0 && (!recent || s.lastPlayedAt > recent.lastPlayedAt)) recent = s;
  return recent ?? sessions[sessions.length - 1];
}

const friendly = (app: string) => (/spotify/i.test(app) ? "Spotify" : /chrome/i.test(app) ? "Chrome" : /msedge/i.test(app) ? "Edge" : /firefox/i.test(app) ? "Firefox" : /zune|music/i.test(app) ? "Media Player" : app.replace(/\.exe$/i, ""));

/** Khóa ảnh bìa theo bài (khớp `key` script gửi cùng dòng art). */
export const artKeyOf = (rawApp: string, title: string, artist: string) => [rawApp, title, artist].join("|");

export type FullState = MediaState & { rawApp: string };
export type ParsedMedia =
  | { kind: "art"; key: string; url: string }
  | { kind: "none" }
  | { kind: "state"; state: FullState; sessions: MediaSessionBrief[]; raw: MediaSessionRaw[] }
  | { kind: "ignore" };

const MAX_SESSIONS = 16;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown, max: number) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, max);
const ART_RE = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i;

function parseSession(x: unknown): MediaSessionRaw | undefined {
  if (!x || typeof x !== "object") return undefined;
  const j = x as Record<string, unknown>;
  const id = str(j.id, 24);
  if (!/^[0-9a-f]{8}(-\d{1,2})?$/.test(id)) return undefined;
  const rawApp = str(j.app, 300);
  const rep = typeof j.rep === "string" ? ({ none: "off", list: "all", track: "one" } as const)[j.rep.toLowerCase() as "none"] : undefined;
  return {
    ...(typeof j.shuf === "boolean" ? { shuffle: j.shuf } : {}), ...(rep ? { repeat: rep } : {}),
    id, rawApp, app: friendly(rawApp), title: str(j.title, 500), artist: str(j.artist, 500), status: str(j.status, 20),
    pos: Math.max(0, num(j.pos)), dur: Math.max(0, num(j.dur)), upd: Math.max(0, num(j.upd)), rate: num(j.rate), caps: capsFromMask(j.mask),
    sys: j.sys === true || j.sys === 1, playingSince: Math.max(0, num(j.ps)), lastPlayedAt: Math.max(0, num(j.lp)),
  };
}

/**
 * Đọc một dòng JSON từ script. Thuần và KHÔNG ném lỗi (dòng hỏng → "ignore").
 * Phiên chính lấy theo `primary` của script; thiếu/lạc thì dự phòng bằng pickPrimary.
 */
export function parseMediaLine(line: string, now: number = Date.now()): ParsedMedia {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return { kind: "ignore" }; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { kind: "ignore" };
  const o = j as Record<string, unknown>;
  if (typeof o.art === "string") {
    if (!ART_RE.test(o.art)) return { kind: "ignore" };
    return { kind: "art", key: String(o.key ?? ""), url: o.art };
  }
  if (o.none) return { kind: "none" };
  const raw = (Array.isArray(o.sessions) ? o.sessions : []).slice(0, MAX_SESSIONS).map(parseSession).filter((s): s is MediaSessionRaw => !!s);
  if (!raw.length) return { kind: "none" };
  const pinnedFlag = o.pinned === true;
  const named = typeof o.primary === "string" ? raw.find((s) => s.id === o.primary) : undefined;
  const prim = named ?? pickPrimary(raw, null);
  if (!prim || !prim.title) return { kind: "none" };
  const sessions: MediaSessionBrief[] = raw.map((s) => ({ id: s.id, app: s.app, title: s.title, artist: s.artist, playing: s.status === "Playing", caps: s.caps }));
  const state: FullState = {
    rawApp: prim.rawApp, app: prim.app, title: prim.title, artist: prim.artist, status: prim.status, pos: prim.pos, dur: prim.dur, at: now,
    id: prim.id, caps: prim.caps, sessions, ...(prim.shuffle !== undefined ? { shuffle: prim.shuffle } : {}), ...(prim.repeat ? { repeat: prim.repeat } : {}), pinned: pinnedFlag && named === prim,
  };
  return { kind: "state", state, sessions, raw };
}

const publicState = ({ rawApp: _r, ...m }: FullState): MediaState => m;
const ID_RE = /^[0-9a-f]{8}(-\d{1,2})?$/;

export interface MediaModule extends MainModule {
  command(c: "toggle" | "next" | "prev"): void;
  seek(sec: number): void;
  /** Bật/tắt xáo trộn trên phiên chính (SMTC TryChangeShuffleActiveAsync). */
  setShuffle(on: boolean): void;
  /** Đặt chế độ lặp trên phiên chính: off | all (List) | one (Track). */
  setRepeat(mode: "off" | "all" | "one"): void;
  /** Ghim phiên làm chính (id từ sessions()); null = bỏ ghim, quay về tự chọn. false nếu id lạ hoặc script chưa chạy. */
  select(id: string | null): boolean;
  /** Các phiên SMTC đang có (rỗng khi không có phiên). */
  sessions(): MediaSessionBrief[];
  /** EntSettings.media.autoPrimary: false = chỉ theo phiên hệ thống chọn. */
  setAuto(on: boolean): void;
}

/** Đăng ký nghe lúc máy thức dậy, kèm lúc nó đi ngủ (ms). Trả hàm hủy. */
export type WakeWatch = (onWake: (sleptAt: number) => void) => () => void;

export function createMedia(host: ModuleHost, watchWake?: WakeWatch): MediaModule {
  let proc: ChildProcessWithoutNullStreams | undefined;
  /** Ảnh bìa theo bài (app|title|artist), chỉ giữ bài gần nhất. */
  let art: { key: string; url: string } | undefined;
  let last: FullState | undefined;
  let briefs: MediaSessionBrief[] = [];
  /** Mốc vị trí theo phiên (core/media-timeline.ts): sống qua các dòng để ảnh chụp cũ không làm đồng hồ chạy lại. */
  const clocks = new Map<string, TimelineAnchor>();
  /** Áp mốc của mọi phiên trong dòng vừa đọc, trả trạng thái phiên chính với vị trí đã tính. */
  const timed = (s: FullState, raw: MediaSessionRaw[]): FullState => {
    const now = Date.now();
    for (const x of raw) clocks.set(x.id, nextAnchor(clocks.get(x.id), x, now));
    for (const id of [...clocks.keys()]) if (!raw.some((x) => x.id === id)) clocks.delete(id);
    const c = clocks.get(s.id!)!;
    return { ...s, pos: c.pos, at: c.at, ...(c.rate !== 1 ? { rate: c.rate } : {}), ...(c.known ? {} : { posKnown: false }) };
  };
  let unEco: (() => void) | undefined;
  let unWake: (() => void) | undefined;
  /** Lựa chọn autoPrimary gần nhất: gửi lại mỗi lần tiến trình được dựng. */
  let auto: boolean | undefined;
  /** Bản exe từng thoát mà chưa in dòng nào (bị phần mềm diệt virus chặn, WinRT lỗi…): dùng PowerShell tới hết phiên app. */
  let nativeBad = false;
  const nativeExe = (onReady: (exe: string) => void): string | undefined => { const refs = nativeBad ? undefined : winrtRefs(); return refs && nativeProbeExe(join(DATA_DIR, "bin"), "media", MEDIA_CS, undefined, refs, onReady); };
  /** Exe vừa biên dịch xong, đang chờ dòng đầu để thay PowerShell; phiên đang ghim để gửi lại cho tiến trình mới. */
  let next: ChildProcessWithoutNullStreams | undefined;
  let pinned = "";
  const send = (line: string) => { if (proc && !proc.stdin.destroyed && proc.exitCode === null) proc.stdin.write(line + "\n"); };
  return {
    id: "media",
    requiredPermissions: ["Không cần quyền đặc biệt (đọc phiên phát của Windows)"],
    start(ctx: ModuleContext) {
      if (process.platform !== "win32") throw new Error("Media: mới hỗ trợ Windows (macOS: TODO)");
      // start() lần hai (không qua stop): giết bản cũ và gỡ nghe pin trước, không để lại tiến trình PowerShell mồ côi (B5).
      unEco?.(); unEco = undefined; unWake?.(); unWake = undefined;
      const old = proc; proc = undefined; old?.kill();
      const n = next; next = undefined; n?.kill(); pinned = ""; clocks.clear();
      const publish = (full: FullState) => {
        last = full;
        const st = publicState(full);
        ctx.setData(st);
        if (st.status === "Playing") ctx.emit({ key: "now", priority: 1, persistent: true, summary: { icon: "music", text: st.title, sub: st.artist || st.app, tone: "info" }, data: { ...st, art: undefined } });
        else ctx.remove("now");
      };
      unWake = watchWake?.((sleptAt) => {
        const now = Date.now();
        for (const [id, c] of clocks) clocks.set(id, skipSleep(c, sleptAt, now));
        const at = last && clocks.get(last.id!)?.at;
        if (last && at !== undefined && at !== last.at) publish({ ...last, at });
      });
      let spoke = false;
      const onLine = host.guard("media", (line: string) => {
        spoke = true;
        const r = parseMediaLine(line);
        if (r.kind === "ignore") return;
        if (r.kind === "art") {
          art = { key: r.key, url: r.url };
          if (last && artKeyOf(last.rawApp, last.title, last.artist) === art.key) publish({ ...last, art: art.url });
          return;
        }
        if (r.kind === "none") { last = undefined; briefs = []; ctx.remove("now"); ctx.setData(undefined); return; }
        briefs = r.sessions;
        const s = timed(r.state, r.raw);
        publish({ ...s, ...(art?.key === artKeyOf(s.rawApp, s.title, s.artist) ? { art: art.url } : {}) });
      });
      const hello = (p: ChildProcessWithoutNullStreams) => { for (const l of [`eco:${isPowerSaving() ? 1 : 0}`, ...(auto !== undefined ? [`auto:${auto ? 1 : 0}`] : []), ...(pinned ? [`select:${pinned}`] : [])]) if (!p.stdin.destroyed) p.stdin.write(l + "\n"); };
      // Lần chạy đầu sau khi cài: PowerShell chạy ngay (~95 MB), exe (~19 MB) biên dịch xong thì thay LIỀN trong phiên này: dòng đầu của exe tới rồi mới dừng PowerShell.
      const exe = nativeExe((file) => {
        if (proc !== me || next || nativeBad) return;
        let on = false;
        const nx = (next = spawnLines(file, [], (l) => {
          if (!on) { if (next !== nx) return; on = true; next = undefined; proc = nx; me.kill(); }
          if (proc === nx) onLine(l);
        }));
        nx.on("exit", () => { if (!on) { if (next === nx) { nativeBad = true; next = undefined; } } else if (proc === nx) host.fail("media", new Error("Tiến trình media đã thoát"), true); });
        hello(nx);
      });
      const me = exe ? spawnLines(exe, [], onLine) : spawnPs(writeScript("media.ps1", MEDIA_SCRIPT), onLine);
      proc = me;
      if (exe) { const bad = () => { if (!spoke && proc === me) nativeBad = true; }; me.on("exit", bad); me.on("error", (e) => { bad(); if (proc === me && me.pid === undefined) host.fail("media", e, true); }); }
      me.on("exit", () => { if (proc === me) host.fail("media", new Error("Tiến trình media đã thoát"), true); }); // exit của bản đã thay thế không làm hỏng bản mới
      hello(me);
      unEco = onPowerSaving((on) => send(`eco:${on ? 1 : 0}`));
    },
    stop() { unEco?.(); unEco = undefined; unWake?.(); unWake = undefined; const p = proc; proc = undefined; art = undefined; last = undefined; briefs = []; pinned = ""; clocks.clear(); p?.kill(); const n = next; next = undefined; n?.kill(); },
    command(c) { send(c); },
    seek(sec) { if (Number.isFinite(sec) && sec >= 0 && proc && !proc.stdin.destroyed && proc.exitCode === null) proc.stdin.write(`seek:${sec.toFixed(1)}\n`); },
    setShuffle(on) { send(`shuffle:${on ? 1 : 0}`); },
    setRepeat(mode) { if (mode === "off" || mode === "all" || mode === "one") send(`repeat:${mode}`); },
    select(id) {
      if (!proc || proc.stdin.destroyed || proc.exitCode !== null) return false;
      if (id === null) { pinned = ""; send("select:"); return true; }
      if (typeof id !== "string" || !ID_RE.test(id) || !briefs.some((b) => b.id === id)) return false;
      pinned = id;
      send(`select:${id}`);
      return true;
    },
    sessions() { return briefs.map((b) => ({ ...b, caps: [...b.caps] })); },
    setAuto(on) { auto = on; send(`auto:${on ? 1 : 0}`); },
  };
}
