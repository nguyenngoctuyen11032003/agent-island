# M6-remote: WSL2, SSH, container, fuzz máy chủ hook (mục 10.4 và phần fuzz của 10.8)

Hợp đồng: `src/core/agent-types.ts` (không sửa: `RemoteEnv`, `RemoteKind`, `ENV_TOKEN_HEADER`, `MAX_REMOTE_ENVS`, `REMOTE_CHANNELS`, `AgentsSettings.remote`, `EnvelopeRemote`).
Mọi file mới không import `electron`: đường dẫn, đồng hồ, bộ sinh ngẫu nhiên, fs, bảng giao diện mạng đều truyền vào.

## Đã làm

| File | Nội dung |
|---|---|
| `src/core/remote-env.ts` (thuần) | `parseWslConfig`, `resolveWslMode`, `isPrivateAddr`, `listenCandidates/pickListenAddress`, `ipInCidr`, `maskToPrefix`, `normalizeRemoteAddress`, `isSafeHookHost`, `sanitizeLabel`, `shQuote`, kiểu DTO IPC (`RemoteStatus`, `ListenerStatus`, `CreateResult`, `ScriptResultDto`) |
| `src/main/remote/env-store.ts` | `createEnvStore({ file, now, random, fs?, touchFlushMs? })` |
| `src/main/remote/script.ts` | `buildSetupScript`, `sampleClaudeHooks` (sinh kịch bản bash) |
| `src/main/remote/service.ts` | `createRemoteService({...})`: trạng thái, tạo/thu hồi, kịch bản, `verifyEnv`, quản lý listener thứ hai |
| `src/main/server.ts` | xác thực môi trường, giới hạn riêng từng môi trường/IP, `startRemoteServer`, `serverStats`, siết hạn kết nối chậm |
| `hook/hook.js` | chế độ từ xa theo biến môi trường `AGENT_ISLAND_*` |
| `src/renderer/remote/**`, `src/renderer/i18n/remote.ts` | `RemoteSection` (+ `RemoteSectionView`, `SecretPanel`, store thuần, client IPC, CSS `rmt-`) |
| `tests/remote/**`, `tests/hardening/fuzz-{server,hook}.test.ts` | xem mục Kiểm chứng |

### 1. Token riêng cho từng môi trường
- Token = `aie_` + base64url(32 byte ngẫu nhiên mật mã) = 256 bit. Chỉ trả về ở `create()`. Đĩa (`remote-envs.json`, quyền 600, ghi tạm rồi đổi tên) chỉ có SHA-256(muối ‖ token) và muối 128 bit. `list()/get()` không có băm/muối/token.
- `verify(envId, token)`: so sánh hằng-thời-gian (`timingSafeEqual`), envId lạ vẫn tốn cùng một lần băm giả, môi trường đã thu hồi trả `null`.
- Nhãn làm sạch (≤ 40 điểm mã, bỏ ký tự điều khiển/hai chiều/vô hình) và LUÔN lấy từ kho. Máy chủ ghi đè `envelope.envId` bằng id đã xác thực và XÓA `envId` khỏi phong bì cục bộ, nên hook không thể mạo nhãn của môi trường khác (có test).
- `touch` ghi `lastSeenAt` thưa (mặc định 60 s/lần ghi đĩa); `flush()` ghi bù khi thoát. Trần `MAX_REMOTE_ENVS` đếm môi trường còn dùng; bản đã thu hồi được giữ để giao diện hiện "đã thu hồi" nhưng bị cắt ở 3 lần trần.
- Tệp hỏng: đổi tên `remote-envs.json.corrupt-<ms>`, bắt đầu rỗng, không ném lỗi.

### 2. Máy chủ (`src/main/server.ts`)
- `startServer(port, token, handlers, options)` giữ nguyên chữ ký; thêm `options.verifyEnv(envId, token) → RemoteEnv | null`. Header `x-agent-island-env-token` (+ `x-agent-island-env-id`, hoặc `envId` trong phong bì: khi đó kiểm sau khi đọc body). Có header env-token thì CHỈ kiểm token môi trường (không rơi về token chính).
- Chữ ký handler ngược-tương-thích: `onEvent(env, remote?)`, `onPermission(env, res, remote?)`. `onStatus` KHÔNG bao giờ được gọi cho môi trường (số liệu hạn mức của máy khác không trộn vào máy này; `/status` từ môi trường trả 404).
- Giới hạn: `rateMax` (3000/10 s) chỉ đếm token chính; `rateMaxPerEnv` (1000) riêng từng môi trường; `rateMaxPerIp` (1500) và `authFailMax` (20 lần xác thực hỏng → 429) theo IP cho nguồn ngoài loopback; `maxPending` (64) toàn cục + `maxPendingPerEnv` (16); `maxConnections` (512). Mọi Map đếm có trần.
- Listener cục bộ (127.0.0.1) nhận thêm token môi trường: dùng cho `ssh -R`, WSL mirrored, container. Host `host.docker.internal:<cổng>` chỉ được chấp nhận khi kèm token môi trường hợp lệ; Origin luôn bị chặn.
- `startRemoteServer({ host, port, verifyEnv, cidr?, …options }, handlers)`: listener THỨ HAI, chỉ cho WSL NAT. Từ chối (ném `RangeError`) mọi `host` không phải IPv4 riêng/loopback (0.0.0.0, `::`, địa chỉ công cộng, tên máy); bind đúng địa chỉ đó; token chính vô hiệu (401); Host phải đúng `host:port`; nguồn phải là địa chỉ riêng và, nếu có `cidr`, thuộc đúng mạng của giao diện đã chọn (403); Origin bị chặn.
- `serverStats(server)` → `{ pending, pendingByEnv }` để test/chẩn đoán rò bộ đếm.

### 3. Hook từ xa (`hook/hook.js`)
- Có BẤT KỲ biến nào trong `AGENT_ISLAND_HOST` (mặc định 127.0.0.1), `AGENT_ISLAND_PORT` (mặc định 47631), `AGENT_ISLAND_ENV_ID`, `AGENT_ISLAND_ENV_TOKEN` thì vào chế độ từ xa; không biến nào thì hành vi cũ y nguyên.
- Host chỉ nhận: `localhost`, `host.docker.internal`, IPv4 loopback/RFC 1918. Cấu hình sai (host lạ, cổng sai, envId/token sai định dạng, thiếu token) = `invalid`: KHÔNG gửi đi đâu, KHÔNG rơi về token chính/cổng cục bộ; sự kiện vào spool cục bộ, quyền rơi về terminal.
- Chế độ từ xa không đọc `config.json` và `token` của máy đó; gửi header env-token + env-id và `envId` trong phong bì; `--status` không gửi gì. Quyền luôn hỏi island (island tự trả `{}` nếu tắt "duyệt từ island"); `AGENT_ISLAND_APPROVE=0` để terminal hỏi luôn.
- Giữ tính chất cũ: luôn thoát 0, không in gì ngoài một quyết định hợp lệ, hạn chờ quyết định ≤ 590 s (`AGENT_ISLAND_DECISION_TIMEOUT_MS` chỉ để rút ngắn). Thêm: hạn KẾT NỐI 3 s ở chế độ từ xa (gói bị tường lửa thả không làm treo terminal tới 590 s), hạn gửi sự kiện từ xa 1,5 s (cục bộ vẫn 500 ms), và chặn bộ đệm phản hồi 1 MB.
- Spool từ xa: sự kiện thường gửi hỏng thì ghi vào `~/.agent-island/spool.ndjson` CỦA MÔI TRƯỜNG ĐÓ (có `envId`, không có token). Island chỉ phát lại spool cùng máy nên spool từ xa KHÔNG được phát lại tự động. Chủ ý: nếu không, bất kỳ ai ghi được vào tệp đó sẽ mạo được phiên.
- Cú pháp hook giữ ở mức Node cũ (không `?.`, `??`) vì có thể chạy bằng Node cũ bên trong WSL/máy từ xa.

### 4. Kịch bản cài (người dùng tự chạy)
`createRemoteService(...).create({kind,label})` trả `{ env, token, script, host, sshCommand?, firewallCommand? }`. Kịch bản bash:
- nhúng `hook.js` bằng heredoc CÓ trích dẫn với dấu kết ngẫu nhiên; `umask 077`; không `curl | sh`, không `eval`;
- ghi `~/.agent-island/env.sh` (quyền 600: `AGENT_ISLAND_ENV_ID/TOKEN/PORT/HOST`) và `claude-hooks.sample.json` (lệnh `. ~/.agent-island/env.sh; node ~/.agent-island/hook.js`, token KHÔNG nằm trong settings.json); không đụng `~/.claude`, bước gộp hooks vào settings.json do người dùng làm tay;
- host theo loại: mirrored và ssh = `127.0.0.1`; container = `host.docker.internal`; NAT = dò `ip route show default` (cổng mặc định = địa chỉ máy chủ Windows, theo tài liệu Microsoft) mỗi lần hook chạy, dự phòng bằng địa chỉ vEthernet đã chọn; ssh: in lệnh `ssh -R <cổng>:127.0.0.1:<cổng> <người-dùng>@<máy-chủ>` để chạy trên Windows;
- cuối cùng thử nối TCP (không gửi dữ liệu) và báo OK/không tới được.
Token chỉ nằm trong kịch bản vừa sinh. `setupScript({envId})` cho môi trường đã có KHÔNG chứa token: kịch bản hỏi token lúc chạy (`read -s`); nếu người dùng dán token thì phải qua `verify` mới nhúng.

## Phân tích mạng WSL2

Nguồn: [Accessing network applications with WSL](https://learn.microsoft.com/en-us/windows/wsl/networking) (cập nhật 2026-06) và [Advanced settings configuration in WSL](https://learn.microsoft.com/en-us/windows/wsl/wsl-config) (cập nhật 2026-10).

| Chế độ (`[wsl2] networkingMode`) | Hook trong WSL gọi island thế nào | Việc island làm |
|---|---|---|
| `mirrored` (Windows 11 22H2+) | Tài liệu: "Connect to Windows servers from within Linux using the localhost address 127.0.0.1" (`::1` không hỗ trợ). Hook gọi thẳng 127.0.0.1:<cổng> | Dùng listener 127.0.0.1 sẵn có + token môi trường. Không mở thêm cổng. |
| `nat` (mặc định; giá trị lạ cũng thành NAT) | 127.0.0.1 của WSL là chính WSL, KHÔNG tới Windows. Tài liệu: địa chỉ máy chủ Windows là cổng mặc định, `ip route show \| grep -i default \| awk '{ print $3}'` | Listener thứ hai, bind đúng địa chỉ vEthernet (WSL) của Windows (lấy từ `os.networkInterfaces()`), chỉ token môi trường, nguồn phải thuộc đúng mạng đó. Địa chỉ đổi mỗi lần WSL khởi động: `service.sync()` định kỳ, hook dò lại gateway mỗi lần chạy. |
| `bridged` (đã lỗi thời), `consomme`/`virtioproxy`, `none` | Không có cách nối an toàn tự động | Báo "không hỗ trợ", gợi ý mirrored/NAT hoặc loại SSH (`ssh -R`). `create` loại `wsl` bị từ chối trước khi tạo môi trường (không để lại bản mồ côi). |

- `auto` đọc `%UserProfile%\.wslconfig` (chỉ đọc, ≤ 64 KB); không có tệp = NAT. Người dùng có thể ép `mirrored`/`nat`; ép khác `.wslconfig` thì giao diện cảnh báo.
- Tường lửa: NAT cần cho phép kết nối vào cổng đó từ mạng vEthernet. `status().firewallCommand` đưa lệnh `New-NetFirewallRule ... -LocalAddress <địa chỉ đã chọn> -RemoteAddress LocalSubnet` để NGƯỜI DÙNG tự chạy (PowerShell quản trị); app không tự thêm luật. Tài liệu còn nêu Hyper-V firewall bật mặc định (Windows 11 22H2+, WSL 2.0.9+) và lệnh `Set-NetFirewallHyperVVMSetting`/`New-NetFirewallHyperVRule` cho kết nối vào WSL; chiều WSL tới Windows chưa kiểm chứng trên máy thật (xem Giới hạn).
- Chọn địa chỉ nghe (`listenCandidates`): CHỈ IPv4 riêng (RFC 1918), không `internal`, mặt nạ /8../30 liền khối, trên giao diện tên `vEthernet (WSL…)`, `vEthernet (Default Switch)`, `vEthernet (…Docker/nat…)`, `docker0`, `br-…`. Loại `vEthernet (External)` (cầu nối ra LAN thật), Wi-Fi/Ethernet, link-local 169.254, loopback, IPv6, địa chỉ công cộng. Không bao giờ 0.0.0.0.

## Quyết định về TLS

KHÔNG làm TLS (tự ký + ghim chứng chỉ). Lý do:
1. Chiều quan trọng nhất (máy ngoài, SSH) đã có mã hóa và xác thực máy chủ nếu dùng `ssh -R`: đây là đường được khuyến nghị cho mọi máy ngoài. Agent Island không bao giờ nghe trên LAN.
2. Trên giao diện ảo vEthernet của WSL/Hyper-V, gói tin không rời máy (cầu ảo nội bộ). Rủi ro còn lại (một tiến trình khác trong cùng máy/VM nghe lén) bị hạn chế bằng: bind đúng một địa chỉ riêng, chỉ nhận nguồn trong mạng đó, token 256 bit riêng cho từng môi trường thu hồi được, hook từ chối gửi token tới host lạ.
3. Tự ký + ghim đòi sinh X.509 trong tiến trình chính (cần thêm thư viện, ngoài phạm vi vùng này), phân phối vân tay vào kịch bản và hook phải kiểm bằng `https` kèm `checkServerIdentity`; làm nửa vời sẽ cho cảm giác an toàn giả. Nếu sau này cần, hook nhận thêm `AGENT_ISLAND_PIN` (SHA-256 chứng chỉ) là chỗ mở rộng tự nhiên; cần test + hướng dẫn trước khi bật.
Nội dung sự kiện (lệnh, tên dự án) đi dạng HTTP trên mạng ảo cục bộ; giao diện nói rõ điều này.

## Kiểm chứng

✅ = đã chạy thật trong phiên này. Bằng chứng là lệnh vitest ở dưới.

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| Phần thuần (`.wslconfig`, địa chỉ, CIDR, nhãn, `shQuote`) | ✅ | `tests/remote/remote-env.test.ts` (17) |
| Kho token (băm, thu hồi, trần, ghi thưa, tệp hỏng, đĩa thật) | ✅ | `tests/remote/env-store.test.ts` (13) |
| Máy chủ: token sai/thu hồi/envId lạ/nhãn giả/Origin/Host/rate theo môi trường/pending theo môi trường | ✅ | `tests/remote/server-env.test.ts` (24) |
| Listener thứ hai bind đúng địa chỉ riêng, từ chối 0.0.0.0/công cộng, chỉ token môi trường, cidr | ✅ | cùng file |
| Listener thứ hai trên giao diện ẢO THẬT của máy này (`vEthernet (Default Switch)` 172.29.240.1), nguồn không phải loopback, giới hạn theo IP, chặn dò token, 127.0.0.1 không tới được | ✅ | cùng file, nhóm "giao diện ảo thật" (tự bỏ qua nếu máy không có giao diện như vậy) |
| Hook từ xa bằng `child_process` thật + máy chủ giả/thật; từ chối host/cổng/token lạ; không đọc token chính; quyết định hợp lệ; hạn kết nối | ✅ | `tests/remote/hook-remote.test.ts` (26) |
| Kịch bản: không `curl|sh`, heredoc có trích dẫn, `bash -n`, CHẠY THẬT bằng Git Bash trong thư mục tạm, rồi chạy hook đã cài trỏ vào server thật (đầu-cuối, mirrored) | ✅ | `tests/remote/script-service.test.ts` (19). Dùng `C:\Program Files\Git\bin\bash.exe`, không phải `bash.exe` của WSL. |
| Service: phát hiện chế độ, `sync()` mở/đóng/đổi địa chỉ listener, `verifyEnv` theo bật/tắt, token không còn sau tạo | ✅ | cùng file (listener dùng `startRemote` giả) |
| Giao diện: render vi/en, bí mật hiện một lần, store với client giả, CSS `rmt-`, tương phản ≥ 4,5:1, a11y (role/aria/label) | ✅ | `tests/remote/ui.test.ts` (22). Không có jsdom: tương tác kiểm ở tầng store, render bằng `react-dom/server`. |
| Fuzz máy chủ (400 yêu cầu thô × 3 chế độ, body lớn/sâu, header giả, slowloris, đóng ngang, hủy quyền hàng loạt, handler ném lỗi chứa bí mật) | ✅ | `tests/hardening/fuzz-server.test.ts` (10), hạt giống 20260101 (đổi bằng `FUZZ_SEED`) |
| Fuzz hook (180 ca stdin × biến môi trường × phản hồi island, stdin 20 MB, lồng 300k tầng, phản hồi 12 MB) | ✅ | `tests/hardening/fuzz-hook.test.ts` (4), hạt giống 20260202 |
| Test cũ của hook/server vẫn xanh | ✅ | `npx vitest run tests/remote tests/hardening tests/codex tests/functional`: 33 file, 739 test pass. `npm run typecheck` sạch. |
| WSL2 thật (NAT và mirrored): hook trong WSL → island | ⚠️ | Máy này có `wsl.exe` nhưng chỉ có distro `docker-desktop` (Stopped); không cài/chạy gì trong WSL của bạn. Đã ĐỌC: `wsl.exe --status` (mặc định WSL2), `wsl.exe -l -v`, `%UserProfile%\.wslconfig` (chỉ `memory`, `swap`, nên NAT mặc định), `Get-NetIPAddress` (có `vEthernet (Default Switch)`; `vEthernet (WSL)` chưa có vì WSL tắt). Phần phía Windows (bind/lọc/nhận) được thử trên giao diện ảo thật như trên; phần phía WSL (`ip route`, kết nối thật qua vEthernet WSL, Hyper-V firewall) CHƯA thử. |
| SSH `-R` thật | ⚠️ | Chưa thử với máy chủ SSH thật. Phần island phía Windows là listener 127.0.0.1 đã được kiểm (token môi trường + Host 127.0.0.1). |
| Container (`host.docker.internal`) thật | ⚠️ | Chưa chạy container. Đã kiểm phía island chấp nhận Host `host.docker.internal:<cổng>` chỉ khi có token môi trường. Chưa xác nhận Docker Desktop chuyển kết nối tới đúng listener 127.0.0.1 (nghi ngờ hợp lý là có, theo tài liệu Docker Desktop, nhưng chưa thử). |
| Claude Code/Codex thật chạy hook từ xa | ⚠️ | Chưa thử. |

Kịch bản thử WSL cho người dùng: sau khi tích hợp, bật "Môi trường từ xa", tạo môi trường loại WSL, chép kịch bản vào `wsl.exe -d <distro> -- bash` (hoặc dán trong terminal WSL), rồi gộp `claude-hooks.sample.json` vào `~/.claude/settings.json` trong WSL. Kiểm: dòng "OK: tới được Agent Island tại <host>:<cổng>" ở cuối kịch bản.

## Lỗi tìm được

1. **Kết nối chậm (slowloris) sống thêm tới 30 s sau hạn**: `server.requestTimeout/headersTimeout` của Node chỉ được kiểm mỗi `connectionsCheckingInterval` (mặc định 30 s), nên `requestTimeoutMs: 700` thực tế không cắt trong 2 s. Test đỏ trước (0/150 kết nối bị cắt, cả test "thân gửi chậm" treo quá 30 s), sau khi đặt `connectionsCheckingInterval = clamp(requestTimeoutMs/2, 200, 5000)` thì xanh (đã thử lại bằng cách bỏ dòng đó: đỏ). Thêm trần `maxConnections = 512`.
2. **Hook từ xa có thể treo terminal tới 590 s** khi địa chỉ bị tường lửa thả gói (không từ chối): hạn chờ quyết định áp cả lúc kết nối. Đã thêm hạn kết nối 3 s riêng cho chế độ từ xa (có test với 10.255.255.1, thoát sau ~3 s).
3. Hook đệm phản hồi không giới hạn (`out += c`): phản hồi 12 MB vẫn an toàn nhưng tốn bộ nhớ; nay cắt ở 1 MB (quyết định bị cắt thì `validDecision` từ chối, rơi về terminal).
4. Ngoài ra fuzz KHÔNG tìm thấy sập, rò bí mật (console/stdout/stderr/thân phản hồi/spool), rò bộ đếm `pending` hay ô nhiễm prototype ở máy chủ và hook.
5. Hai test không thuộc vùng này hết giờ khi chạy cả bộ song song trong máy bận (`tests/inbox/store-bench.test.ts` bench 50 ms, `tests/work/study-store.test.ts` importNotes). Chạy riêng thì qua; không liên quan thay đổi này.

## API cho người tích hợp

```ts
// src/main/remote/env-store.ts
createEnvStore(deps: { file: string; now?: () => number; random?: (n: number) => Buffer; fs?: EnvStoreFs; touchFlushMs?: number }): EnvStore
interface EnvStore { list(): RemoteEnv[]; get(id): RemoteEnv|null; create(kind, label?): { env: RemoteEnv; token: string }; verify(envId, token): RemoteEnv|null; revoke(id): boolean; remove(id): boolean; touch(id, at?): void; flush(): void }
// create ném EnvStoreError("limit" | "kind")

// src/main/remote/service.ts
createRemoteService(deps: {
  store: EnvStore;
  hookSource: () => string;                    // readFileSync(hookJsSource(), "utf8")
  settings: () => { enabled: boolean; wslMode: "auto" | "mirrored" | "nat" };   // settings.features.agents.remote
  port: () => number;                          // ctx.settings.port
  handlers?: ServerHandlers;                   // bắt buộc nếu gọi sync()
  readWslConfig?, interfaces?, serverOptions?, startRemote?, log?  // tùy chọn (mặc định đọc thật)
}): RemoteService
interface RemoteService {
  status(): RemoteStatus;  list(): RemoteEnv[];
  create({ kind, label? }): CreateResult;      // { ok:true, env, token, script, host, sshCommand?, firewallCommand? } | { ok:false, error }
  revoke(id): boolean;
  setupScript({ envId?, kind?, label?, token? }): ScriptResultDto | CreateResult;
  verifyEnv(envId, token): RemoteEnv | null;   // dùng làm ServerOptions.verifyEnv (null khi tắt remote; ghi lastSeen)
  sync(): Promise<ListenerStatus>;  startWatch(ms = 30000): () => void;  stop(): Promise<void>;
}

// src/main/server.ts
interface ServerHandlers {
  onEvent(env: HookEnvelope, remote?: RemoteEnv): void;
  onPermission(env: HookEnvelope, res: ServerResponse, remote?: RemoteEnv): void;
  onStatus(payload): void;
}
interface ServerOptions { …cũ; verifyEnv?; rateMaxPerEnv?; rateMaxPerIp?; maxPendingPerEnv?; authFailMax?; maxConnections? }
startServer(port, token, handlers, options?): Promise<Server>
startRemoteServer({ host, port, verifyEnv, cidr?, ...ServerOptions }, handlers): Promise<Server>   // ném RangeError nếu host không phải IPv4 riêng/loopback
serverStats(server): { pending: number; pendingByEnv: Record<string, number> }
```

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Tôi KHÔNG sửa file chung. Cần nối:

1. **`src/main/index.ts` (boot)**: dựng dịch vụ trước `startServer`, rồi truyền `verifyEnv` và đổi hai handler nhận `remote`:
   ```ts
   const remoteSvc = createRemoteService({
     store: createEnvStore({ file: join(DATA_DIR, "remote-envs.json") }),
     hookSource: () => readFileSync(hookJsSource(), "utf8"),
     settings: () => agentsSettings(ctx.settings).remote,   // settings.features.agents.remote
     port: () => ctx.settings.port,
     handlers,                                              // CHÍNH đối tượng handler đưa cho startServer (cùng onEvent/onPermission/onStatus)
     log,
   });
   await startServer(ctx.settings.port, token, handlers, { verifyEnv: (id, t) => remoteSvc.verifyEnv(id, t) });
   void remoteSvc.sync(); const stopWatch = remoteSvc.startWatch();
   // khi cài đặt agents.remote đổi (settingsListeners): void remoteSvc.sync();
   // before-quit: stopWatch(); void remoteSvc.stop();
   ```
   `handlers.onEvent = (env, remote) => applyEnvelope(env, remote)`; `onPermission: (env, res, remote) => { … }` truyền `remote` xuống chỗ dựng `AgentEvent`/`broker.add`.
2. **Nhãn → `AgentEvent.envLabel`**: nhãn CHỈ lấy từ `remote.label` (tham số thứ hai/ba của handler). KHÔNG dùng `env.envId` của phong bì để tra nhãn hay xác định môi trường: spool cục bộ (`drainSpool`) có thể chứa phong bì mang `envId` (hook chạy ở chế độ từ xa trên chính máy này lúc island tắt); `applyEnvelope(env)` không có `remote` thì phải bỏ qua `envId`. Gợi ý: `normalizeHook(env, opts)` giữ nguyên, sau đó `ev.envLabel = remote?.label`.
3. **`src/main/features/remote.ts`** (đăng ký ns `remote`, kênh `REMOTE_CHANNELS`):
   - `list` → `remoteSvc.list()`
   - `status` → `remoteSvc.status()`
   - `create` (`{kind,label}`) → `remoteSvc.create(args)`; sau đó `void remoteSvc.sync()`
   - `revoke` (`id`) → `remoteSvc.revoke(id)` rồi `broker`/phiên của môi trường đó nên được dọn nếu muốn (tùy chọn)
   - `script` (`{envId?,kind?,label?,token?}`) → `remoteSvc.setupScript(args)`
   Tham số kiểm kiểu bên trong (truyền thẳng `unknown`). KHÔNG ghi log kết quả của `create`/`script` (chứa token).
4. **Cài đặt**: `settings.features.agents.remote` đã có `{ enabled, wslMode }` mặc định TẮT/`auto`. Trang Cài đặt › Agent import `RemoteSection` từ `src/renderer/remote` và truyền `settings={agents.remote}` + `save={(patch) => saveAgents({ remote: { ...agents.remote, ...patch } })}`. Component tự import `./remote.css` (không cần thêm vào `styles/`). Đăng ký namespace i18n `remote` (`src/renderer/i18n/remote.ts`) vào `i18n.ts`; component hiện dùng `makeTr` trực tiếp từ dict nên chạy được trước khi đăng ký.
5. **preload / global.d.ts**: thêm `"remote"` vào `NAMESPACES` (preload) và `IslandNsName`. Client dùng `window.island.remote.invoke("list"|"create"|"revoke"|"script"|"status", …)`.
6. **Thẻ phiên**: hiện `session.envLabel` (chuỗi đã làm sạch ≤ 40 ký tự, vẫn nên thoát khi dựng HTML, React đã thoát).
7. **Tray/dọn**: `remoteSvc.stop()` khi thoát (ghi bù `lastSeenAt`, đóng listener thứ hai).
8. **README bảng "Riêng tư và kết nối mạng"** thêm dòng:
   | Bạn bật "Môi trường từ xa" trong Cài đặt › Agent | Chỉ trên máy này: 127.0.0.1 (WSL mirrored, `ssh -R`, container) và, riêng WSL NAT, MỘT địa chỉ riêng của giao diện ảo vEthernet (WSL). Không bao giờ 0.0.0.0 hay LAN | Sự kiện hook của agent chạy trong môi trường đó (lệnh, tên dự án, yêu cầu duyệt). Xác thực bằng token riêng mỗi môi trường, thu hồi được; mặc định TẮT |
   và ở bảng kiểm chứng README thêm các dòng ⚠️ cho WSL2/SSH/container thật như mục Kiểm chứng ở trên.
9. **Trang "Dữ liệu của bạn"**: liệt kê `remote-envs.json` (chỉ băm token, nhãn, thời điểm thấy lần cuối), có nút xóa.
10. **CI/`tests/integrate`**: nếu có test chặn CSS ngoài `styles/`, thêm ngoại lệ cho `src/renderer/remote/remote.css` hoặc chuyển file sang `src/renderer/styles/remote.css` (nội dung giữ nguyên, bỏ dòng `import "./remote.css"` trong `RemoteSection.tsx`).

## Giới hạn

- Spool từ xa không được phát lại tự động (xem trên). Island tắt hoặc remote tắt thì sự kiện từ xa bị mất (quyền rơi về terminal).
- Hook từ xa cần Node.js trong môi trường đó (như hook cục bộ).
- Không tự gộp `hooks` vào `~/.claude/settings.json` ở máy từ xa (tránh ghi đè cấu hình người dùng); kịch bản đưa tệp mẫu.
- Không tự thêm luật tường lửa Windows; chỉ đưa lệnh.
- Địa chỉ vEthernet (WSL) chỉ xuất hiện khi WSL đang chạy; `sync()` định kỳ 30 s nên có độ trễ tối đa chừng đó sau khi WSL khởi động.
- Không có TLS (xem lý do); nội dung sự kiện đi HTTP trên mạng ảo cục bộ/đường hầm SSH.
- Cổng mirrored: nếu Hyper-V firewall chặn chiều WSL tới Windows trên máy nào đó, cần luật `New-NetFirewallHyperVRule` (chưa gặp, chưa kiểm).
- Đếm tốc độ theo cửa sổ cố định, không phải token bucket: có thể dồn tối đa 2× hạn mức quanh ranh giới cửa sổ.
