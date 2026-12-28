# Agent Island hook cho Windows KHÔNG có Node.js (Windows PowerShell 5.1). Cùng hành vi quan sát được với hook.js; với `--source codex` cùng hành vi
# với codex-hook.js. Luôn thoát 0, lỗi gì cũng không in gì. Trình cài chỉ dùng tệp này khi không tìm thấy Node.js (src/cli/hooks-config.ts).
#   powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File hook.ps1 [--source <agent>] [--status [--chain <base64url>]]
# KHÔNG hỗ trợ hook từ xa (WSL2/SSH/container dùng hook.js): có biến AGENT_ISLAND_{HOST,PORT,ENV_ID,ENV_TOKEN} thì không gửi gì, không đọc token.
# Để chạy nhanh: không nạp module, không truy vấn WMI/CIM, không biên dịch C#. Vì vậy phong bì không có `ppid` (island dùng claudePid).
# Tệp PHẢI giữ BOM UTF-8 (PowerShell 5.1 đọc tệp không BOM theo bảng mã ANSI); chuỗi trong mã chỉ dùng ASCII.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

try {
    # Phiên `claude` do chính Agent Island khởi chạy (trợ lý CLI) không phải agent của bạn: bỏ qua.
    if ($env:AGENT_ISLAND_INTERNAL) { exit 0 }

    $argv = [string[]]@($args)
    function Get-ArgValue([string]$name) {
        $i = [Array]::IndexOf($script:argv, $name)
        if ($i -ge 0 -and $i + 1 -lt $script:argv.Length) { return $script:argv[$i + 1] }
        return ''
    }

    $utf8 = [Text.UTF8Encoding]::new($false)
    $isStatus = $argv -ccontains '--status'
    $agent = 'claude'
    $source = Get-ArgValue '--source'
    if (@('claude', 'codex', 'gemini', 'cursor', 'copilot', 'opencode', 'aider') -ccontains $source) { $agent = $source }
    $isCodex = $agent -ceq 'codex'

    # `--status --chain <base64url>`: nối status line sẵn có của người dùng (src/core/statusline-chain.ts).
    $chain = ''
    if ($isStatus) {
        $b64 = Get-ArgValue '--chain'
        if ($b64 -cmatch '^[A-Za-z0-9_-]{1,4000}$') {
            try {
                $std = $b64.Replace('-', '+').Replace('_', '/')
                $std = $std.PadRight($std.Length + ((4 - $std.Length % 4) % 4), '=')
                $chain = $utf8.GetString([Convert]::FromBase64String($std))
            } catch { $chain = '' }
        }
    }

    # Giờ hook được gọi = lúc tiến trình này khởi động (PowerShell mất vài trăm ms mới chạy tới đây; reducer xếp sự kiện theo giờ này).
    $epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
    try { $startUtc = [Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime() } catch { $startUtc = [DateTime]::UtcNow }
    $started = [long]($startUtc - $epoch).TotalMilliseconds
    $clock = [Diagnostics.Stopwatch]::StartNew()

    # Đọc stdin dạng BYTE rồi giải mã UTF-8 (bảng mã của console sẽ làm hỏng tiếng Việt). Phòng khi stdin không đóng: 3 giây không có gì thì thôi.
    $inStream = [IO.MemoryStream]::new()
    $reading = [Console]::OpenStandardInput().CopyToAsync($inStream)
    if (-not $reading.Wait(3000) -and $inStream.Length -eq 0) { exit 0 }
    $reading.Wait()
    $inBytes = $inStream.ToArray()

    [void][Reflection.Assembly]::LoadWithPartialName('System.Web.Extensions')
    $json = [Web.Script.Serialization.JavaScriptSerializer]::new()
    $json.MaxJsonLength = [int]::MaxValue
    $json.RecursionLimit = 200

    # JSON chặt như JSON.parse (bộ phân tích của .NET nhận cả khóa không ngoặc, chuỗi ngoặc đơn...).
    function Test-StrictJson([string]$s) {
        $t = [regex]::Replace($s, '\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})', '@')
        $t = [regex]::Replace($t, '"[^"\\\x00-\x1f]*"|\btrue\b|\bfalse\b|\bnull\b|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?', ']')
        $t = [regex]::Replace($t, '(?:^|:|,)(?:\s*\[)+', '')
        return $t -cmatch '^[\],:{}\s]*$'
    }
    # Trả đối tượng JSON (IDictionary) hoặc $null nếu không phải JSON hợp lệ dạng object.
    function Read-JsonObject([string]$s) {
        try {
            if (-not (Test-StrictJson $s)) { return $null }
            $v = $script:json.DeserializeObject($s)
            if ($v -is [Collections.IDictionary]) { return $v }
        } catch { }
        return $null
    }
    function ConvertTo-JsonText([string]$s) { return $script:json.Serialize($s) }
    function Get-Field($o, [string]$key) {
        if ($o -is [Collections.IDictionary] -and $o.ContainsKey($key)) { return , $o[$key] }
        return $null
    }

    # Cùng quy tắc với src/main/paths.ts: AGENT_ISLAND_HOME (tuyệt đối) dùng cho thử nghiệm; không thì %USERPROFILE%\.agent-island.
    $dataDir = "$env:AGENT_ISLAND_HOME".Trim()
    if ($dataDir -notmatch '^(?:[\\/]|[A-Za-z]:[\\/])') {
        $profileDir = $env:USERPROFILE
        if (-not $profileDir) { $profileDir = [Environment]::GetFolderPath('UserProfile') }
        $dataDir = [IO.Path]::Combine($profileDir, '.agent-island')
    }

    $remote = $false
    foreach ($v in @($env:AGENT_ISLAND_HOST, $env:AGENT_ISLAND_PORT, $env:AGENT_ISLAND_ENV_ID, $env:AGENT_ISLAND_ENV_TOKEN)) { if ("$v".Trim()) { $remote = $true } }

    # Payload được GHÉP NGUYÊN VĂN vào phong bì (không tuần tự hóa lại: số, mảng rỗng, khóa khác hoa/thường giữ đúng).
    $text = $utf8.GetString($inBytes).TrimStart([char]0xFEFF).Trim()
    $payload = $null
    if ($text) { $payload = Read-JsonObject $text }
    $raw = $text.Replace("`r", ' ').Replace("`n", ' ')

    $port = 47631
    $approve = $false
    $token = ''
    if (-not $remote) {
        try {
            $cfg = Read-JsonObject ([IO.File]::ReadAllText([IO.Path]::Combine($dataDir, 'config.json'), $utf8).TrimStart([char]0xFEFF).Trim())
            $p = Get-Field $cfg 'port'
            if ($p -is [int] -and $p -gt 0 -and $p -lt 65536) { $port = $p }
            $a = Get-Field $cfg 'approveFromIsland'
            $approve = [bool]$a
        } catch { }
        try { $token = [IO.File]::ReadAllText([IO.Path]::Combine($dataDir, 'token'), $utf8).Trim() } catch { }
    }

    # POST tới island trên 127.0.0.1; trả thân phản hồi khi 200, còn lại ném lỗi. Không proxy, không theo chuyển hướng.
    function Send-Island([string]$route, [string]$body, [int]$timeoutMs) {
        [Net.ServicePointManager]::Expect100Continue = $false
        $bytes = $script:utf8.GetBytes($body)
        $q = [Net.HttpWebRequest]::Create("http://127.0.0.1:$($script:port)$route")
        $q.Method = 'POST'
        $q.Proxy = $null
        $q.AllowAutoRedirect = $false
        $q.KeepAlive = $false
        $q.ContentType = 'application/json'
        $q.ContentLength = $bytes.Length
        $q.Headers.Add('x-agent-island-token', $script:token)
        $q.Timeout = $timeoutMs
        $q.ReadWriteTimeout = $timeoutMs
        $w = $q.GetRequestStream()
        $w.Write($bytes, 0, $bytes.Length)
        $w.Close()
        $res = $q.GetResponse()
        try {
            if ([int]$res.StatusCode -ne 200) { throw 'status' }
            $stream = $res.GetResponseStream()
            $got = [IO.MemoryStream]::new()
            $buf = [byte[]]::new(8192)
            # Quyết định hợp lệ chỉ vài trăm byte: phần thừa bị bỏ (thân bị cắt thì không còn là JSON => terminal tự hỏi).
            while (($n = $stream.Read($buf, 0, $buf.Length)) -gt 0) { if ($got.Length -lt 1048576) { $got.Write($buf, 0, $n) } }
            return $script:utf8.GetString($got.ToArray())
        } finally { $res.Close() }
    }

    function Write-Out([byte[]]$bytes, [int]$count) {
        $o = [Console]::OpenStandardOutput()
        $o.Write($bytes, 0, $count)
        $o.Flush()
    }

    # Cùng cách giữ spool với hook.js (xoay tệp khi quá 4 MB) / codex-hook.js (quá 5 MB thì bỏ).
    function Add-Spool([string]$body) {
        try {
            [void][IO.Directory]::CreateDirectory($script:dataDir)
            $file = [IO.Path]::Combine($script:dataDir, 'spool.ndjson')
            $info = [IO.FileInfo]::new($file)
            $size = 0
            if ($info.Exists) { $size = $info.Length }
            if ($script:isCodex) {
                if ($size -ge 5242880) { return }
            } elseif ($size -gt 4194304) {
                try {
                    $old = [IO.Path]::Combine($script:dataDir, 'spool.old.ndjson')
                    [IO.File]::Delete($old)
                    [IO.File]::Move($file, $old)
                } catch { }
            }
            $bytes = $script:utf8.GetBytes($body + "`n")
            for ($i = 0; $i -lt 5; $i++) {
                try {
                    # AppendData: ghi nối nguyên tử, nhiều hook chạy cùng lúc không đè nhau.
                    $fs = [IO.FileStream]::new($file, [IO.FileMode]::Append, [Security.AccessControl.FileSystemRights]::AppendData,
                        [IO.FileShare]'ReadWrite, Delete', 4096, [IO.FileOptions]::None)
                    try { $fs.Write($bytes, 0, $bytes.Length) } finally { $fs.Close() }
                    return
                } catch { [Threading.Thread]::Sleep(20) }
            }
        } catch { }
    }

    function Get-Envelope {
        $envParts = [Collections.Generic.List[string]]::new()
        if (-not $script:isCodex -and $null -ne $env:CLAUDE_CODE_ENTRYPOINT) { $envParts.Add('"entrypoint":' + (ConvertTo-JsonText $env:CLAUDE_CODE_ENTRYPOINT)) }
        if ($null -ne $env:TERM_PROGRAM) { $envParts.Add('"termProgram":' + (ConvertTo-JsonText $env:TERM_PROGRAM)) }
        $envParts.Add('"wtSession":' + $(if ($env:WT_SESSION) { 'true' } else { 'false' }))
        $vscode = 'false'
        foreach ($k in [Environment]::GetEnvironmentVariables().Keys) { if (([string]$k).StartsWith('VSCODE_', [StringComparison]::Ordinal)) { $vscode = 'true'; break } }
        $envParts.Add('"vscode":' + $vscode)
        $head = '{"v":1,"agent":"' + $script:agent + '","ts":' + $script:started
        if (-not $script:isCodex) {
            # "1" = có người tương tác, "0" = `claude -p` chạy nền.
            if ($env:CLAUDE_CODE_SESSION_ATTENDED -ceq '1') { $envParts.Add('"attended":true') }
            elseif ($env:CLAUDE_CODE_SESSION_ATTENDED -ceq '0') { $envParts.Add('"attended":false') }
            if ("$env:CLAUDE_PID" -match '^\s*\+?(\d{1,15})') { $head += ',"claudePid":' + [long]$Matches[1] }
        }
        return $head + ',"env":{' + ($envParts -join ',') + '},"payload":' + $script:raw + '}'
    }

    # Chỉ in đúng một quyết định PermissionRequest hợp lệ (allow/deny). Mọi thứ khác => '' => không in gì => terminal tự hỏi.
    # Claude: in NGUYÊN VĂN (giữ updatedPermissions/updatedInput). Codex: chỉ giữ behavior + message (như codex-hook.js).
    function Get-Decision([string]$answer) {
        $j = Read-JsonObject $answer.Trim()
        $h = Get-Field $j 'hookSpecificOutput'
        $d = Get-Field $h 'decision'
        $eventName = Get-Field $h 'hookEventName'
        $behavior = Get-Field $d 'behavior'
        if (-not ($eventName -is [string] -and $eventName -ceq 'PermissionRequest')) { return '' }
        if (-not ($behavior -is [string] -and ($behavior -ceq 'allow' -or $behavior -ceq 'deny'))) { return '' }
        if (-not $script:isCodex) { return $answer }
        $inner = '"behavior":"' + $behavior + '"'
        if ($behavior -ceq 'deny') {
            $message = Get-Field $d 'message'
            $flat = ''
            if ($message -is [string]) { $flat = [regex]::Replace($message, '\s+', ' ').Trim() }
            if ($flat.Length -gt 300) { $flat = $flat.Substring(0, 299) + [char]0x2026 }
            if ($flat) { $inner += ',"message":' + (ConvertTo-JsonText $flat) }
            else { $inner += ',"message":"Ng\u01b0\u1eddi d\u00f9ng \u0111\u00e3 t\u1eeb ch\u1ed1i t\u1eeb Agent Island."' }
        }
        return '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{' + $inner + '}}}'
    }

    function Send-Hook {
        if ($null -eq $script:payload) { return }
        # Hook từ xa dùng hook.js; ở đây không gửi gì (xem đầu tệp).
        if ($script:remote) { return }
        if ($script:isStatus) {
            try { [void](Send-Island '/status' ('{"v":1,"ts":' + $script:started + ',"payload":' + $script:raw + '}') 1000) } catch { }
            return
        }
        $name = Get-Field $script:payload 'hook_event_name'
        if ($script:isCodex -and $name -isnot [string]) { return }
        $wantsDecision = $name -is [string] -and $name -ceq 'PermissionRequest'
        # Chưa bật duyệt từ island: để terminal tự hỏi.
        if ($wantsDecision -and -not $script:approve) { return }
        $body = Get-Envelope
        if (-not $wantsDecision) {
            try { [void](Send-Island '/event' $body 1500) } catch { Add-Spool $body }
            return
        }
        # Hạn chờ nhỏ hơn timeout 600 s trong cấu hình; AGENT_ISLAND_DECISION_TIMEOUT_MS chỉ để rút ngắn (test).
        $wait = 590000
        $v = 0
        if ([int]::TryParse("$env:AGENT_ISLAND_DECISION_TIMEOUT_MS", [ref]$v) -and $v -gt 0 -and $v -lt $wait) { $wait = $v }
        try {
            $out = Get-Decision (Send-Island '/permission' $body $wait)
            if ($out) { $bytes = $script:utf8.GetBytes($out); Write-Out $bytes $bytes.Length }
        } catch { }
    }

    if (-not $chain) {
        Send-Hook
        exit 0
    }

    # Nối status line: chạy lệnh gốc (cmd.exe như `shell: true` của hook.js) song song với việc gửi số liệu; tối đa 4 s.
    $child = $null
    $written = $null
    $closed = $false
    $outBuf = [IO.MemoryStream]::new()
    try {
        # Bảng mã console có BOM thì .NET chèn BOM vào stdin của tiến trình con: dùng cùng bảng mã nhưng không BOM.
        if ([Console]::InputEncoding.GetPreamble().Length -gt 0) { try { [Console]::InputEncoding = $utf8 } catch { } }
        $si = [Diagnostics.ProcessStartInfo]::new()
        # Đường đầy đủ: UseShellExecute=false tìm tên trần trong thư mục hiện tại (dự án đang mở) trước System32.
        $si.FileName = $(if ($env:ComSpec) { $env:ComSpec } else { [IO.Path]::Combine([Environment]::SystemDirectory, 'cmd.exe') })
        $si.Arguments = '/d /s /c "' + $chain + '"'
        $si.UseShellExecute = $false
        $si.CreateNoWindow = $true
        $si.RedirectStandardInput = $true
        $si.RedirectStandardOutput = $true
        $si.RedirectStandardError = $true
        $child = [Diagnostics.Process]::Start($si)
        $copied = $child.StandardOutput.BaseStream.CopyToAsync($outBuf)
        [void]$child.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
        try {
            $written = $child.StandardInput.BaseStream.WriteAsync($inBytes, 0, $inBytes.Length)
            if ($written.Wait(500)) { $child.StandardInput.Close(); $closed = $true }
        } catch {
            # Lệnh gốc không đọc stdin.
        }
    } catch { $child = $null }

    Send-Hook

    if ($child) {
        try {
            if (-not $closed -and $written -and $written.Wait([Math]::Max(0, 4000 - [int]$clock.ElapsedMilliseconds))) { $child.StandardInput.Close() }
        } catch { }
        $done = $false
        try {
            $done = $copied.Wait([Math]::Max(0, 4000 - [int]$clock.ElapsedMilliseconds)) -and $child.WaitForExit([Math]::Max(0, 4000 - [int]$clock.ElapsedMilliseconds))
        } catch { }
        if (-not $done) {
            # Quá hạn: giết cả cây tiến trình (tiến trình cháu còn giữ ống ra sẽ làm Claude Code phải đợi).
            try {
                $kill = [Diagnostics.ProcessStartInfo]::new([IO.Path]::Combine([Environment]::SystemDirectory, 'taskkill.exe'), "/T /F /PID $($child.Id)")
                $kill.UseShellExecute = $false
                $kill.CreateNoWindow = $true
                $kill.RedirectStandardOutput = $true
                $kill.RedirectStandardError = $true
                [void][Diagnostics.Process]::Start($kill).WaitForExit(2000)
                [void]$copied.Wait(500)
            } catch { }
        }
        $out = $outBuf.ToArray()
        Write-Out $out ([Math]::Min($out.Length, 65536))
    }
} catch { }
exit 0
