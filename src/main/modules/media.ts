import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { spawnPs, writeScript } from "./ps";
import { isPowerSaving, onPowerSaving } from "../power";

/**
 * Media qua System Media Transport Controls (WinRT) cho mọi trình phát, gồm cả trình duyệt.
 * Tiến trình PowerShell thường trú (đọc mỗi 1,5 s trong tiến trình đó, chỉ in khi có thay đổi).
 * Ảnh bìa: đọc Thumbnail của phiên phát (khi đổi bài), gửi dạng data URL. macOS chưa làm.
 * Tiết kiệm pin: lệnh "eco:1" giãn nhịp đọc còn 4 s/lần ("eco:0" trả về 1,5 s); lệnh điều khiển vẫn xử lý ngay.
 */
const SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
Add-Type -TypeDefinition 'using System;using System.Threading;using System.Collections.Concurrent;public static class In{public static ConcurrentQueue<string> Q=new ConcurrentQueue<string>();public static volatile bool Closed;public static void Start(){var t=new Thread(()=>{string l;while((l=Console.In.ReadLine())!=null)Q.Enqueue(l);Closed=true;});t.IsBackground=true;t.Start();}}'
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
$m=Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$last=''; $lp=0; $la=0; $ls=''; $artKey=''; $artTry=0; $eco=$false
while($true){
  # App đã thoát (stdin đóng, kể cả khi bị kill): tự thoát, không để tiến trình mồ côi.
  if([In]::Closed){ exit }
  $cmd=$null; $acted=$false
  while([In]::Q.TryDequeue([ref]$cmd)){
    if($cmd -like 'eco:*'){ $eco=($cmd -eq 'eco:1'); continue }
    $s=$m.GetCurrentSession()
    if($s){
      $acted=$true
      if($cmd -like 'seek:*'){ $sec=0.0; if([double]::TryParse($cmd.Substring(5),[Globalization.NumberStyles]::Float,[Globalization.CultureInfo]::InvariantCulture,[ref]$sec)){ [void]$s.TryChangePlaybackPositionAsync([long]($sec*10000000)) } }
      else { switch($cmd){ 'toggle'{[void]$s.TryTogglePlayPauseAsync()} 'next'{[void]$s.TrySkipNextAsync()} 'prev'{[void]$s.TrySkipPreviousAsync()} } }
    }
  }
  # Vừa điều khiển: đợi trình phát cập nhật rồi gửi trạng thái mới ngay (không chờ hết chu kỳ).
  if($acted){ Start-Sleep -Milliseconds 220; $last='' }
  $s=$m.GetCurrentSession()
  if($s){
    $p=Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    if(-not $p){ Start-Sleep -Milliseconds 1500; continue }
    $pi=$s.GetPlaybackInfo(); $tl=$s.GetTimelineProperties()
    $o=@{app=$s.SourceAppUserModelId;title=$p.Title;artist=$p.Artist;status=[string]$pi.PlaybackStatus;pos=[int]$tl.Position.TotalSeconds;dur=[int]$tl.EndTime.TotalSeconds}
  } else { $o=@{none=$true} }
  # Ảnh bìa: chỉ đọc khi đổi bài; trình duyệt thường cập nhật ảnh sau tên bài nên thử lại vài lần.
  if($s){
    $tk=($o.app,$o.title,$o.artist) -join '|'
    if($tk -ne $artKey){ $artKey=$tk; $artTry=0 }
    if($artTry -ge 0 -and $artTry -lt 6){
      $artTry++
      $a=Art $p
      if($a){ $artTry=-1; [Console]::Out.WriteLine((@{art=$a;key=$tk}|ConvertTo-Json -Compress)); [Console]::Out.Flush() }
    }
  }
  $j=$o|ConvertTo-Json -Compress
  $key=($o.app,$o.title,$o.artist,$o.status,[int]($o.pos/10),$o.none) -join '|'
  $nowMs=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $jump=$false
  if($s){ $exp=$lp; if($ls -eq 'Playing'){ $exp=$lp+($nowMs-$la)/1000 }; if([Math]::Abs($o.pos-$exp) -gt 3){ $jump=$true } }
  if($key -ne $last -or $jump){ $last=$key; if($s){ $lp=$o.pos; $la=$nowMs; $ls=$o.status }; [Console]::Out.WriteLine($j); [Console]::Out.Flush() }
  # Ngủ theo nhịp 100 ms: lệnh mới (phát/tạm dừng/tua) được xử lý gần như tức thì.
  $nap=15; if($eco){ $nap=40 }
  for($i=0; $i -lt $nap -and [In]::Q.IsEmpty -and -not [In]::Closed; $i++){ Start-Sleep -Milliseconds 100 }
}
`;

export interface MediaState { app: string; title: string; artist: string; status: string; pos: number; dur: number; at: number; art?: string }

const friendly = (app: string) => (/spotify/i.test(app) ? "Spotify" : /chrome/i.test(app) ? "Chrome" : /msedge/i.test(app) ? "Edge" : /firefox/i.test(app) ? "Firefox" : /zune|music/i.test(app) ? "Media Player" : app.replace(/\.exe$/i, ""));

type FullState = MediaState & { rawApp: string };
const publicState = ({ rawApp: _r, ...m }: FullState): MediaState => m;

export function createMedia(host: ModuleHost): MainModule & { command(c: "toggle" | "next" | "prev"): void; seek(sec: number): void } {
  let proc: ChildProcessWithoutNullStreams | undefined;
  /** Ảnh bìa theo bài (app|title|artist), chỉ giữ bài gần nhất. */
  let art: { key: string; url: string } | undefined;
  let last: FullState | undefined;
  let unEco: (() => void) | undefined;
  const send = (line: string) => { if (proc && !proc.stdin.destroyed && proc.exitCode === null) proc.stdin.write(line + "\n"); };
  return {
    id: "media",
    requiredPermissions: ["Không cần quyền đặc biệt (đọc phiên phát của Windows)"],
    start(ctx: ModuleContext) {
      if (process.platform !== "win32") throw new Error("Media: mới hỗ trợ Windows (macOS: TODO)");
      const script = writeScript("media.ps1", SCRIPT);
      const publish = (full: FullState) => {
        last = full;
        const st = publicState(full);
        ctx.setData(st);
        if (st.status === "Playing") ctx.emit({ key: "now", priority: 1, persistent: true, summary: { icon: "music", text: st.title, sub: st.artist || st.app, tone: "info" }, data: { ...st, art: undefined } });
        else ctx.remove("now");
      };
      proc = spawnPs(script, host.guard("media", (line: string) => {
        const j = JSON.parse(line) as Record<string, unknown>;
        if (typeof j.art === "string") {
          if (!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(j.art)) return;
          art = { key: String(j.key ?? ""), url: j.art };
          const k = last ? [last.rawApp, last.title, last.artist].join("|") : "";
          if (last && k === art.key) publish({ ...last, art: art.url });
          return;
        }
        if (j.none || !j.title) { last = undefined; ctx.remove("now"); ctx.setData(undefined); return; }
        const rawApp = String(j.app ?? "");
        const key = [rawApp, String(j.title), String(j.artist ?? "")].join("|");
        const full = { rawApp, app: friendly(rawApp), title: String(j.title), artist: String(j.artist ?? ""), status: String(j.status ?? ""), pos: Number(j.pos) || 0, dur: Number(j.dur) || 0, at: Date.now(), ...(art?.key === key ? { art: art.url } : {}) };
        publish(full);
      }));
      proc.on("exit", () => { if (proc) host.fail("media", new Error("Tiến trình media đã thoát")); });
      send(`eco:${isPowerSaving() ? 1 : 0}`);
      unEco = onPowerSaving((on) => send(`eco:${on ? 1 : 0}`));
    },
    stop() { unEco?.(); unEco = undefined; const p = proc; proc = undefined; art = undefined; last = undefined; p?.kill(); },
    command(c) { send(c); },
    seek(sec) { if (Number.isFinite(sec) && sec >= 0 && proc && !proc.stdin.destroyed && proc.exitCode === null) proc.stdin.write(`seek:${sec.toFixed(1)}\n`); },
  };
}
