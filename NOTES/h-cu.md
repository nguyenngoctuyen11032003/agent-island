# Gói H — Điều khiển máy (h-cu)

Trợ lý nhìn màn hình, rồi điều khiển chuột/bàn phím và mở ứng dụng, **qua một lớp người gác an toàn** và một máy chủ MCP để CLI (`claude -p`, `codex exec`) dùng như công cụ.
Nhánh `feat/h-cu`. Tính năng **mặc định TẮT** (`settings.features.cu.enabled=false`) và **chưa có nhà cung cấp nào gắn MCP** (phần đó thuộc `providers/safety.ts`, ngoài vùng của gói này: xem "YÊU CẦU CHO NGƯỜI TÍCH HỢP").

## 1. Công cụ cho mô hình

Một công cụ **`computer`** theo đúng lược đồ `computer_20251124` của Anthropic (mô hình đã được huấn luyện với nó) + 3 công cụ riêng cho Windows.

| Công cụ | Tham số |
|---|---|
| `computer` | `action` ∈ screenshot, cursor_position, mouse_move, left_click, right_click, middle_click, double_click, triple_click, left_click_drag, left_mouse_down, left_mouse_up, scroll, type, key, hold_key, wait, zoom; `coordinate` [x,y]; `start_coordinate`; `text` (với chuột/cuộn: phím giữ kèm, vd "ctrl"; với type: nội dung; với key/hold_key: tổ hợp xdotool); `scroll_direction` up/down/left/right; `scroll_amount`; `duration` (giây); `region` [x1,y1,x2,y2] |
| `open_app` | `name` (tên ứng dụng; bảng dựng sẵn + lối tắt .lnk/.url của launcher; KHÔNG nhận đường dẫn .exe) |
| `list_windows` | không có |
| `focus_window` | `title` |

- Mô tả công cụ ghi rõ **`display_width_px` / `display_height_px`** của ảnh (lấy từ `GET /v1/health` của người gác lúc `tools/list`).
- **Mọi tọa độ là pixel của ẢNH mới nhất.** Lõi đổi sang pixel vật lý trên màn hình ảo (`imageToScreen`, có hiệu chỉnh để khứ hồi chính xác; thực đo lệch ≤ 0,61 DIP so với tâm nút).
- **Ảnh**: cạnh dài ≤ 1568 và ≤ ~1,15 MP, giữ tỉ lệ, không phóng to (`fitSize`). Màn 1920×1080 → **1430×804**. JPEG q90 (≈160 KB; PNG ≈358 KB).
- **Mỗi hành động trả ảnh mới** sau khi màn hình ổn định: chờ 40 ms, chụp, lặp mỗi 40 ms đến khi 2 lần băm liên tiếp bằng nhau hoặc hết hạn (`settleMax` 600 ms; `open_app` 2000 ms và đợi cửa sổ mới tối đa ~3 s). Không có trễ nhân tạo nào ngoài khoảng cách tối thiểu 80 ms của bộ giới hạn tần suất. Chụp lỗi sau hành động **không** làm hành động thất bại.
- Phím theo cú pháp xdotool (`Return`, `Page_Down`, `super`, `ctrl+shift+t`, `Menu`, chữ hoa đơn → shift+chữ); chuỗi "Down Down Return" (≤ 8 tổ hợp) chạy tuần tự; `hold_key` tối đa 10 s.
- Thông báo lỗi nêu rõ nguyên nhân và kích thước màn hình (vd `coordinate (1480, 10) is outside the screen (1430x804)`, `unknown field "x" (this call accepts: action, coordinate, text)`).
- **Đường API và đường CLI**: đường CLI (`claude -p`, `codex exec`) dùng công cụ MCP `computer` này. Đường API (khóa Anthropic) sẽ dùng công cụ gốc `computer_20251124` nhưng gọi **CÙNG backend người gác** (`POST /v1/action` với cùng `args`) — nối ở đợt sau, nên kiểm tra an toàn/hỏi duyệt/nhật ký giống hệt. (Ghi cả trong `buildMcpConfig()` và `mcp-config.ts`.)

## 2. Kiến trúc

```
CLI (claude/codex) ──stdio──> src/mcp/cu-server (cu-mcp.js, tự chứa, node:http)
                                  │ HTTP 127.0.0.1:<cổng ngẫu nhiên>, Bearer token (env AGENT_ISLAND_CU_TOKEN)
                                  ▼
 src/main/cu/server.ts ──> guard.ts (MỘT đường cho mọi hành động) ──> executor.ts ──> helper.ts (PowerShell thường trú)
                              │  validate → risk → (hỏi duyệt) → giới hạn tần suất → tuần tự → audit      │ lệnh dòng ASCII, base64
                              ▼                                                                            ▼
                      service.ts (máy trạng thái phiên, hotkey, nguồn điện)       C# (Add-Type): chuột/phím/cửa sổ/GDI
```

- **Lõi thuần `src/core/cu/`** (không import electron): `types`, `validate` (lược đồ nghiêm từng action), `keys`, `coords` (`fitSize`, `makeFrame`, `imageToScreen`, `imageRectToScreen`), `risk`, `describe`, `limiter`, `session` (`off → armed → running ⇄ paused → stopped`), `audit` (che bí mật), `untrusted`, `hotkey`, `control` (pha rảnh / đang làm / đang nhường), `overlay-place` (quy đổi pixel vật lý sang DIP).
- **Người gác `src/main/cu/`**: `server.ts` (HTTP cục bộ; sai token 401, Host lạ 400, có Origin 403, GET 405), `guard.ts`, `executor.ts`, `service.ts`, `helper.ts` + `helper-script.ts`, `fastcap.ts`, `native.ts` (Electron: hotkey, nguồn điện, bảo vệ cửa sổ khỏi ảnh chụp, đường chụp dự phòng), `control.ts`, `shield.ts`, `pointer-window.ts`, `audit-store.ts`, `apps.ts`, `mcp-config.ts`, `index.ts` (cửa ngõ: `buildMcpConfig()`, `startCuSession()`, `startCuSessionForUser()`, `cuSessionActive()`).
- **Thực thi gốc Windows, không thêm phụ thuộc npm**: một tiến trình PowerShell thường trú, nạp bằng `writeScript` + `-File`. Giao thức dòng ASCII `id<TAB>lệnh<TAB>đối số` → `id<TAB>JSON`, chuỗi là base64. Lệnh: ping/init/mark/state/desktop/pos/move/click/mbtn/drag/wheel/text/keys/hold/release/focus/windows/raise/warm/cap/enc/zoom. Windows PowerShell 5.1 chỉ biên dịch C# 5 (không `?.`, không nội suy chuỗi).
  - Vì sao tự có PS riêng mà không dùng `platform/windows.ts`/`foreground-win.ts`: cần MỘT tiến trình giữ trạng thái (nút đang giữ, phím modifier, bitmap vừa chụp), logic `raise` riêng và vòng đời gắn chặt với phiên (đóng ⇒ nhả hết chuột/phím).
  - Gõ chữ dùng `SendInput` KEYEVENTF_UNICODE (tiếng Việt, emoji ngoài BMP đúng); kéo nội suy (số bước = clamp(khoảng cách/10, 8, 90), 6 ms/bước); cuộn 1 nấc WHEEL_DELTA 120 mỗi sự kiện.
- **Chụp ảnh nhanh**: `cap` (BitBlt + CAPTUREBLT vào Bitmap, băm FNV) → `enc` (thu nhỏ bicubic + JPEG q90 từ bitmap đã giữ, không chụp lại) → `zoom` cho vùng. `desktopCapturer` có sàn ~450–700 ms nên chỉ là **đường dự phòng** (một lần lỗi ⇒ dùng dự phòng đến hết phiên). Dịch vụ gọi `warm` lúc bắt đầu phiên để biên dịch trước C#.
- **Không có lớp phủ** (đổi 2026-12-25): trên màn hình chỉ còn con trỏ của trợ lý; dừng và duyệt việc rủi ro nằm trong bong bóng chat (cửa sổ island: `orb/OrbBubble.tsx`, `cu/ApprovalCard.tsx`, `cu/useCuControl.ts`).

## 3. An toàn người dùng

- Mặc định TẮT; **phiên chỉ mở theo ý người dùng**: `cu:session-start` từ nút thật, hoặc hoặc đơn trực tiếp của họ → `startCuSessionForUser()` (đủ mọi điều kiện của `start()`; họ vừa dừng sau khi giao việc thì đơn đó không mở lại). Không có thẻ đề xuất; chữ của mô hình và dữ liệu không tin cậy không mở được phiên. Phiên không có hạn giờ.
- Cửa sổ của app được `setContentProtection(true)` trong phiên ⇒ **không lọt vào ảnh chụp**. Vì trợ lý không thấy bong bóng chat, `shield.ts` cho island nhận chuột xuyên qua mỗi khi điểm nó sắp chạm nằm trong khung.
- Phím dừng khẩn cấp toàn cục (mặc định Ctrl+Alt+Shift+S, đổi được; chỉ đăng ký khi có phiên). Người dùng động vào chuột/phím thì trợ lý nhường và tự làm tiếp khi họ ngừng tay 5 s; khóa máy/ngủ/màn hình UAC thì dừng.
- Nhật ký cục bộ `~/.agent-island/cu-audit.jsonl`, đã che bí mật, không ghi chữ nhạy cảm; xóa được trong Cài đặt. Không telemetry; không gửi gì ra ngoài ngoài ảnh chụp mà chính nhà cung cấp AI của người dùng nhận.
- Hỏi duyệt: hết 60 s = **TỪ CHỐI**. Hành động chạy tuần tự. Mức phiên `ask-high` (mặc định: chỉ hỏi rủi ro cao) hoặc `ask-medium` (hỏi từ rủi ro vừa); **rủi ro cao luôn hỏi ở cả hai mức**; ở `ask-high` KHÔNG còn thẻ "lần đầu nhấp/gõ vào ứng dụng" (`medium:new-app`), kể cả ứng dụng/trang chat (chủ máy chỉ muốn hỏi việc nguy hiểm; gửi vẫn là `high:send` kèm người nhận, gồm Enter trong ô chat và nút không tên; nút có tên không nói lên việc gửi, ví dụ nhãn dán đặt tên, sẽ chạy không hỏi). Thẻ đó chỉ còn ở `ask-medium` để giữ duyệt gộp trong đúng ứng dụng; cài đặt lưu từ bản chưa có `autoStart` được chuyển một lần sang `ask-high`; kéo thả sang ứng dụng khác là rủi ro cao (`high:drop`); việc gửi/xóa/trả tiền/thả tệp đã duyệt chỉ chạy khi cửa sổ, tiêu đề, ô soạn và nội dung còn nguyên như trên thẻ (`Scene` trong `guard.ts`, kiểm sau khi duyệt và kiểm lại ngay trước khi thực thi); `blocked` không bao giờ chạy.
- **Phiên nghỉ khi việc xong** (`CuService.rest()`, `AgentService` gọi khi lượt dùng phiên kết thúc): về `armed`, hủy lời gọi còn bị giữ của việc cũ. Nhờ vậy người dùng chạm chuột giữa hai đơn không làm đơn sau phải chờ.
- **Duyệt bằng giọng** (`src/core/voice-approval.ts`): gửi/xóa/trả tiền phải nói kèm loại việc ("đồng ý xóa"); thẻ mật khẩu/UAC/bảo mật chỉ bấm; Câu nghe không chắc không duyệt được thẻ điều khiển máy.

- Chữ trong ảnh/cửa sổ do trang web/ứng dụng tạo ra được coi là KHÔNG tin cậy (`untrusted`): văn bản gõ chứa từ khóa nguy hiểm được nâng lên rủi ro cao.

### Bảng rủi ro × hành động

| Rủi ro | Hành động |
|---|---|
| thấp (không hỏi) | screenshot, cursor_position, zoom, mouse_move, scroll, wait, list_windows |
| vừa (hỏi ở `ask-medium`) | left/right/middle/double/triple_click, left_mouse_down/up, left_click_drag, type, phím thường (Enter, Tab, ctrl+c…; Win, Win+S; Ctrl+W/F4 trong trình duyệt), hold_key, open_app, focus_window |
| cao (luôn hỏi) | gửi/đăng, trả tiền; **xóa tệp/dữ liệu (kể cả đưa vào Thùng rác), gỡ ứng dụng, định dạng ổ, đặt lại máy** (theo nút/mục menu/phím Delete, Enter; chữ mơ hồ như "Remove", "Định dạng" chỉ tính khi cửa sổ cho biết đang gỡ/định dạng); win+r và các tổ hợp Win khác ngoài nhóm an toàn, Win/Win+S có phím theo sau trong cùng chuỗi; Alt+F4, Ctrl+Q, Ctrl+W ngoài trình duyệt; gõ tên shell vào tìm kiếm của Start; lệnh shell/terminal trong chữ gõ; thao tác trên ô mật khẩu / UAC / cửa sổ bảo mật; chữ gõ chứa nội dung nguy hiểm |
| chặn | Ctrl+Alt+Del, Win+L, đường dẫn/đuôi thực thi (.exe, .bat, .ps1, …) cho `open_app` |

Trình duyệt nhận theo tên tiến trình: tiêu đề trang không làm nó thành shell/cửa sổ bảo mật. Ở thanh địa chỉ chỉ địa chỉ gốc của trang công khai (không đường dẫn, tham số, cổng, nhãn dài hay dãy số dài) chạy thẳng; chữ giống URL khác là `high:link` vì đó là đường gửi dữ liệu ra ngoài. Câu văn nhắc tên công cụ trong trình soạn thảo không bị coi là lệnh. Việc thao tác máy gọi WebSearch/WebFetch của CLI vẫn hỏi. Không đọc được ô focus: cú nhấp thường ở ứng dụng đã biết (không phải shell/bảo mật/chat) là vừa; gõ, phím, kéo vẫn là cao.

`key`/`hold_key` lấy mức xấu nhất trong mọi tổ hợp của chuỗi (chặn thắng); `mouse_button` xếp như click.

## 4. Kiểm chứng

### 4.1 Số đo thật (máy này: 1920×1080 vật lý, tỉ lệ 1,25; ảnh 1430×804; Node 24, Electron 45)
Đo bằng `scripts/cu/verify.mjs`, đi qua cổng gác thật (HTTP + token), mỗi mẫu 10–12 lần.

| Phép đo | Trung vị | p95 |
|---|---|---|
| **Chụp màn hình đầu-cuối** (GDI + thu nhỏ + JPEG + HTTP) | **128 ms** (lần đo riêng: 122–138); **167 ms** trong lần chạy toàn bộ lúc máy bận | 138 / 187 ms |
| **Click + ảnh mới đã ổn định** | **357 ms** (lần chạy toàn bộ: 381 ms) | 396 / 405 ms |
| mouse_move + ảnh mới | 289–300 ms | 325 ms |
| type 80 ký tự + ảnh mới | 452–499 ms (400 ký tự gõ đúng từng ký tự) | 487 ms |
| kéo 150 DIP + ảnh mới | 723–771 ms (núm 10→160 / 209→359) | — |
| cuộn 5 nấc + ảnh mới | 540 ms (scrollTop 206) | — |
| đường dự phòng `desktopCapturer` | 716 ms | 893 ms |

⚠️ Mục tiêu "chụp < 150 ms" **đạt khi máy rảnh (128 ms) nhưng không đạt ở lần chạy toàn bộ lúc máy bận (167 ms)**. Nên harness chỉ coi < 150 ms là THÔNG TIN và đặt cổng cứng ở 250 ms (phát hiện việc rơi về `desktopCapturer`). Trước khi chuyển sang GDI: chụp 451 ms, click+ảnh 1085 ms.

### 4.2 Harness thật (`node scripts/cu/verify.mjs [--only a,b] [--out dir]`)
Cửa sổ đích do harness dựng (`scripts/cu/target/`, một tiến trình Electron riêng, trên cùng, góc trên-trái: nút, ô nhập, ô mật khẩu, textarea, vùng cuộn, núm kéo). App chạy với `AGENT_ISLAND_HOME`, `--user-data-dir`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` tạm và cổng CDP riêng; thoát bằng CDP `Browser.close`. **Không đụng app đã cài, `~/.claude`, `~/.codex`, `~/.agent-island` thật, registry.** Mỗi lần thử chuột kéo dài vài giây trên cửa sổ đích của harness (không điều khiển cửa sổ/ứng dụng thật của người dùng, không thử Paint/cờ).

Các kết quả dưới đây đo TRƯỚC khi bỏ lớp phủ và giới hạn giờ (2026-12-25): những dòng nói về overlay, hết hạn phiên, thẻ đề xuất và thẻ tiếp tục mô tả giao diện không còn nữa; harness đã đổi theo nhưng chưa chạy lại.

Lần chạy toàn bộ cuối cùng (sau thiết kế lại): **87 đạt, 1 hỏng, 25 thông tin, 180 s**. Chỗ hỏng duy nhất là ngưỡng "chụp < 150 ms" (167 ms lúc máy bận) — đã chuyển thành thông tin + cổng 250 ms như trên; các phần sau đó chạy lại (overlay+visual) 12/12 và 7/7 đạt.

✅ đã chạy và thấy đúng:
- Xác thực: sai/thiếu token 401, Host lạ 400, Origin 403, GET 405; công cụ/trường lạ, chữ quá dài bị từ chối.
- Click trái/đúp/phải trúng nút (lệch −0,61/0,20 DIP), sự kiện `isTrusted`, tọa độ ngoài ảnh bị từ chối, mọi click đều trả ảnh mới (14/14).
- Gõ Unicode (kể cả emoji 🏠), Ctrl+A+Delete, Shift+Left; ô mật khẩu ⇒ hỏi (cao), từ chối thì không gõ.
- Kéo 150–200 DIP chính xác; cuộn xuống/lên.
- list_windows / focus_window; open_app tên lạ ⇒ not-found, đường dẫn .exe ⇒ chặn.
- alt+f4 và win+r ⇒ hỏi rồi từ chối; ctrl+alt+delete ⇒ chặn.
- Overlay **không lọt ảnh chụp**: cửa sổ thường của app 0/3705 điểm màu thử, đối chứng dương 3705/3705 (cửa sổ trong suốt thì GDI vốn không thấy).
- Tạm dừng khi người thật nhúc chuột ⇒ thẻ tiếp tục ⇒ chạy tiếp; ask-medium cho phép/từ chối; MCP stdio đủ vòng (`computer.left_click` bấm đúng nút và trả ảnh).
- Hotkey Ctrl+Alt+Shift+S dừng phiên (lý do `hotkey`), rồi hủy đăng ký và đóng cổng; hết hạn phiên; trợ lý đề xuất phiên ⇒ thẻ propose, từ chối ⇒ không có phiên.
- Mắt nhìn overlay (đo trên thiết kế thẻ CŨ, rộng hơn; thẻ gọn mới chưa được nhìn lại) (vi100/en100/vi150, 7 dạng thẻ): ngôn ngữ và cỡ chữ theo cài đặt, thẻ co giãn (72→108, 231→346 px ở 150%), xem trước chữ gõ cắt đúng 2 dòng.

### 4.3 Test tự động
`npx vitest run tests/cu tests/cu-ui tests/rails tests/security tests/priv tests/hardening tests/design-gates tests/a11y tests/settings-ui tests/i18n` → **86 file / 1562 test xanh**; `npm run typecheck` sạch. (Riêng `tests/cu`: lõi thuần có test thuộc tính, người gác, executor với đồng hồ giả, helper-script tĩnh, fastcap, MCP, overlay-place.)

### 4.4 ⚠️ Chưa kiểm chứng / hạn chế
- ⚠️ `codex exec -c mcp_servers.…env_vars=[…]` (codex-cli 0.166) **chưa chạy thật** để xác nhận chấp nhận khóa `env_vars`; `claude --mcp-config` với `${AGENT_ISLAND_CU_TOKEN}` cũng chưa chạy với CLI thật (đã kiểm chứng đủ vòng MCP stdio bằng client giả ở harness).
- ⚠️ **Giới hạn của thẻ duyệt**: bất kỳ tiến trình nào chạy cùng quyền và tự giả lập chuột được thì có thể bấm "Cho phép". Giảm nhẹ: hành động tuần tự, nút Cho phép chỉ bật sau 700 ms, island cho chuột xuyên qua khi điểm trợ lý sắp bấm nằm trong khung (`shield.ts`), hết hạn = từ chối. Không thể loại bỏ hoàn toàn trên Windows không dùng UIPI/secure desktop.
- ⚠️ Trong lúc trợ lý thao tác, bong bóng chat không nhận bàn phím (không cướp phím đang gõ); phím dừng toàn cục và Esc hai lần là đường thay thế.
- ⚠️ Cửa sổ island được bảo vệ khỏi ảnh chụp trong phiên: **chưa nhìn trên màn hình thật** xem có hiện nền đen quanh bong bóng không (cửa sổ con trỏ từng bị).
- ⚠️ Nút "Bắt đầu phiên" ngay trên island **chưa làm** (chỉ có ở trang Cài đặt → Điều khiển máy).
- ⚠️ Chưa nối vào nhà cung cấp trợ lý (ngoài vùng); chỉ Windows (nền tảng khác `session-start` trả không hỗ trợ).
- Mở ứng dụng thật (Paint/cờ…) **không** thử theo yêu cầu; `open_app` chỉ kiểm bằng tên lạ và đường dẫn bị chặn.

## 5. open_app
Bảng dựng sẵn: Notepad (`notepad.exe`), Paint, Máy tính (calc), File Explorer, Snipping Tool; thêm lối tắt `.lnk/.url` từ `launcherIndex` (so khớp tên đã chuẩn hóa). Không nhận đường dẫn/đuôi thực thi (chặn). Sau khi mở, đợi cửa sổ mới hoặc đổi foreground (≤ ~3 s) rồi mới chụp.

## 6. YÊU CẦU CHO NGƯỜI TÍCH HỢP

### 6.1 Chỉnh file dùng chung (ĐÃ làm trong nhánh, mỗi file 1–4 dòng; kiểm khi gộp)
- `src/main/preload.ts` — thêm `"cu"` vào `NAMESPACES`; `src/renderer/global.d.ts` — thêm `"cu"` vào `IslandNsName`.
- `src/main/features/index.ts` — `import * as cuF` và `{ id: "cu", prefixes: ["cu:"], register: cuF.register }`.
- `src/main/settings-fragments/index.ts` — đăng ký fragment `cu`.
- `vite.config.ts` — input `cuPointer` + CSP regex `/^(launcher|cu-pointer)\.html$/i`.
- `src/renderer/i18n.ts` (nạp `cu`), `src/renderer/settings-tabs/index.ts` (trang `cu`), `src/renderer/settings-model.ts` (`GROUP_OF_PAGE.cu = "agent"` và `PAGE_KEYWORDS.cu`).
- Riêng tư: `src/core/priv-connections.ts` (`NET_CALL_SITES["src/main/cu/server.ts"]`, dòng `cu_server`), `src/core/priv-sources.ts` (nguồn `cu`, mặc định tắt), `src/renderer/priv/{i18n,i18n-conn,model}.ts`.
- Test cập nhật vì có thêm trang/cửa sổ: `tests/rails/i18n.test.ts` (REQUIRED_NS, số = 21), `tests/settings-ui/frame.test.ts`, `tests/priv/sources.test.ts`, `tests/security/code-scan.test.ts`, `tests/security/window-prefs.test.ts`. Cổng chất lượng chỉ giữ hoặc siết.

### 6.2 Cần làm thêm khi tích hợp
1. **`tsconfig.main.json`**: thêm `"src/mcp"` vào `include` (hiện `dist/main/mcp/cu-server/index.js` được phát ra nhờ kiểu tham chiếu trong `mcp-config.ts`; cách sạch hơn là include thẳng).
2. **`src/main/.../smart.ts` ~dòng 106**: điều kiện bảo vệ chống chụp nên HOẶC thêm `cuSessionActive()` (từ `src/main/cu`) để cửa sổ app luôn được ẩn khỏi ảnh khi phiên chạy dù người dùng không bật `hideFromCapture`. (Người gác đã tự bật bảo vệ trong phiên; sửa này chỉ để hai cơ chế không giành nhau.)
3. **Bật MCP trong `providers/safety.ts`** (ngoài vùng của gói này) — đề xuất cụ thể:
   ```ts
   import { buildMcpConfig, proposeCuSession, cuSessionActive } from "../cu";
   // Trước khi spawn: nếu trợ lý cần điều khiển máy và chưa có phiên → hỏi người dùng (thẻ đề xuất, KHÔNG tự bắt đầu).
   if (wantsComputerUse && !cuSessionActive()) await proposeCuSession(5);
   const cfg = cuSessionActive() ? buildMcpConfig() : null;      // null ⇒ KHÔNG gắn công cụ
   // Claude:
   spawn("claude", ["-p", …, ...(cfg?.claudeArgs ?? [])], { env: { ...process.env, ...(cfg?.env ?? {}) } });
   // Codex:
   spawn("codex", ["exec", …(cfg?.codexArgs ?? []), …], { env: { ...process.env, ...(cfg?.env ?? {}) } });
   ```
   Giữ `--allowedTools mcp__agent-island-cu` (đã nằm trong `claudeArgs`); token chỉ đi qua biến môi trường của tiến trình CLI. Đường API (khóa Anthropic): khai báo công cụ gốc `computer_20251124` với `display_width_px/height_px` lấy từ `Guard.info()`/`GET /v1/health`, và chuyển mỗi `tool_use` sang `POST /v1/action {tool:"computer", args}` (cùng backend, cùng nhật ký).
4. `cu:session-start` **chỉ** được gọi từ thao tác bấm thật của người dùng; đừng gọi từ code trợ lý.
5. Tùy chọn: nút "Bắt đầu phiên" trên island (chưa làm).
6. Chạy lại harness trước khi phát hành: `npm run build && node scripts/cu/verify.mjs --out <thư mục tạm>` (ảnh trong `--out` là ảnh MÀN HÌNH THẬT của người chạy — xóa sau khi xem).
