# ux-smart-ui — Orb (nhánh `feat/ux-smart-ui`)

Vùng: dòng `ux-smart-ui` của UX-B (NOTES/ux-plan.md). Hợp đồng với `ux-smart-core`: `src/core/smart-types.ts` (`SmartMode`, `SmartAssistantState`, `SmartState`; kênh `smart:state|get|expand|set-override`). Không sửa tệp của agent đó.

## 1. Đã làm gì

**Orb** = khối cầu thủy tinh ~60 px (vùng bấm 64 px, cửa sổ 104×104) với rìa hữu cơ, vòng sáng mảnh và lõi sáng bên trong; KHÔNG có chữ/biểu tượng; màu chỉ lấy từ token island (`--accent`, `--accent2`, `--bg`, `--ai-wash`, `--ai-warning`, `--ai-danger`).

Ảnh (nằm trong `NOTES/img/`, trước đó chưa có Orb nên không có ảnh "trước"):
- `ux-smart-ui-orb-dark-2x.png` — nền tối, DPR 2, chuyển động đầy đủ. Thứ tự: hàng 1 = nghỉ, thông báo 1–4; hàng 2 = nghe mức mic 0 / 0,5 / 0,9, nói, nói (mẫu thời gian thứ 2); hàng 3 = nói (mẫu 3 và 4), nghĩ.
- `ux-smart-ui-orb-light-1x.png` — nền sáng, DPR 1 (100 %).
- `ux-smart-ui-orb-reduced-2x.png` — giảm chuyển động (tĩnh): trạng thái thể hiện bằng độ sáng + độ dày viền; thông báo 1/2/3/4 phân biệt được (viền sáng hơn → dày hơn → hổ phách → đỏ dày).
- `ux-smart-ui-orb-window-104.png` — ảnh chụp thật cửa sổ 104×104 (đang nghe, trợ lý giữ ẩn bên dưới).

Hành vi:
- Nghỉ: thở rất chậm (5,6 s, ±3,5 %) + các lớp ruột xoáy 30 s/vòng. Thông báo `attention` 1–4: nhịp đập hai nhịp + 2 vòng sóng lan (1,6×), chu kỳ 5,2/3,4/2,2/1,3 s, biên độ tăng theo mức; mức 3 màu cảnh báo, mức 4 màu nguy hiểm. Nghe: co giãn theo `level` (làm mượt lên 60 ms / xuống 240 ms). Nói: các lớp "giọt" co giãn lệch pha theo nhịp âm tiết nên rìa lượn sóng. Nghĩ: xoáy nhanh (2,8 s/vòng). Giảm chuyển động: không có bộ hẹn giờ nào, chỉ đổi độ sáng + viền.
- Nhấp/Enter/Space → bung và gọi `smart:expand` (qua `window.island.smart` nếu đã nối). Rê chuột dừng 650 ms → bung (rê ngang qua rồi đi thì không). Kéo (ngưỡng 5 px) → thả: trượt 180 ms vào cạnh/góc gần nhất của vùng làm việc, vị trí nhớ trong `localStorage["ai-orb-anchor"]` (`{edge,t,display}`, kiểm chặt khi đọc). Nút có `aria-label` ("Mở Agent Island — Đang nghe — Cần xử lý ngay", vi/en), focus-visible, `tabIndex=-1` khi đang mờ.
- Cửa sổ chỉ bao quanh Orb (104×104, dính một cạnh vùng làm việc, làm tròn theo điểm vật lý nên không nhòe ở 125/150/175 %, không bao giờ tràn ra ngoài màn hình). Đa màn hình: neo nhớ `display`; màn hình bị rút → sang màn hình gần nhất; cắm/rút/đổi DPI → `reapply`.
- Chuyển island⇄orb: FLIP hiện có của `IslandFrame` co về đĩa tròn cỡ Orb rồi mờ chéo sang Orb. Renderer điều phối (máy trạng thái thuần `phase.ts`) vì chỉ nó biết khi nào FLIP xong; đổi cỡ cửa sổ làm lúc đĩa còn hiện (neo mặc định giữa-trên, "liền mạch") hoặc lúc không còn gì hiện (neo khác). Giảm chuyển động: không FLIP, chỉ mờ 120 ms.

### Trợ lý vẫn NGHE và NÓI khi đã thu về orb (phát hiện chính)
Mic (`MicSession`), TTS (`Speaker`), barge-in (`useBargeIn`) và trạng thái chế độ nói chuyện trực tiếp đều nằm TRONG state cục bộ của `AssistantView` (chỉ dựng khi island bung ở tab trợ lý) và `speaker.current.cancel()` chạy khi nó bị gỡ. Nên hễ island thu về orb theo cách thông thường là nghe/nói dừng. Cách xử lý (trong vùng của tôi, không sửa tệp trợ lý):
- `orb/activity.ts` đọc DOM của LiveView/AssistantView (`.ai-live`, `.ai-orb.<pha>` + `--lv`, `.ai-thread[aria-busy]`) bằng MutationObserver gom 66 ms, CHỈ khi đang ở tab trợ lý.
- `App.tsx`: khi trợ lý "nóng" (đang nói chuyện/trả lời) thì GIỮ NGUYÊN cây `Expanded` (ẩn, `visibility:hidden`, kích thước bố cục giữ như cũ) dưới Orb; hết việc 2,5 s thì gỡ như cũ; bỏ ghim lúc đang nói chuyện thì giữ island bung thêm 800 ms để main kịp quyết định; không đặt lại `view` về home trong lúc giữ.
- Pha + mức mic cho Orb lấy từ DOM đó (nên Orb đúng cả lúc TTS nói — thứ main không biết).
- Có test canh: nếu ai đổi tên lớp `ai-live`/`ai-orb`/`--lv`/`aria-busy` thì `tests/orb/renderer.test.ts` đỏ.

## 2. Tệp chính
- Lõi thuần: `src/core/orb-geometry.ts` (neo, snap cạnh/góc, DPI, đa màn hình, kéo, hit-test tròn), `src/core/orb-report.ts` (`OrbReport`, `parseOrbReport`).
- Main: `src/main/placement/orb.ts` (`createOrbWindowController`: enter/leave/dragStart/drop/reapply; timer CHỈ trong lúc kéo hoặc trượt), `placement/index.ts` (`createIslandOrb`, `bindOrb`), `placement/controller.ts` (thêm `hold?()`/`onHeld?()` tùy chọn), `src/main/features/orb.ts` (kênh `orb:enter|leave|drag-start|drop|report`, `onOrbReport(cb)`).
- Renderer: `src/renderer/orb/` — `model.ts` (mô hình hoạt ảnh THUẦN: `orbParams`, `frameTransforms`, `beat`, `waveAt`, `speechEnvelope`, `followLevel`, `attentionOf`), `phase.ts` (máy trạng thái chuyển), `Orb.tsx` (+ `orb.css`, bộ hẹn giờ JS duy nhất), `OrbHost.tsx` (kéo/nhấp/rê), `useOrb.ts`, `activity.ts`, `smart.ts`, `bridge.ts`, `labels.ts`; `i18n/orb.ts` (vi+en, tự chứa).
- `IslandFrame.tsx`: thêm prop tùy chọn `contentSize` (giữ bố cục nội dung ẩn ở cỡ cũ).
- `App.tsx`: chỉ nhánh orb (mọi chỗ đánh dấu `ux-smart-ui`): hooks `useSmartState/useOrb/useAssistantActivity`, tính `cmode`/`keepAlive`/`grace`, dò chuột theo hình tròn khi ở orb, `<OrbHost/>`, báo cáo `orbReport` (debounce 120 ms), class `sorb-hidden` khi `smart.mode === "hidden"`.
- Công cụ: `tests/orb/tools/shoot.mjs` (chụp mọi trạng thái, nền sáng/tối/trung, DPR, giảm chuyển động, bảng tổng hợp), `e2e-orb.mjs`, `e2e-orb-assistant.mjs`, `cpu-orb.mjs`, `cpu-variants.mjs` (thử biến thể CSS khi tối ưu).

## 3. Đã chạy thật (✅ = đã chạy và thấy kết quả; ⚠️ = có giới hạn)

| Hạng mục | Kết quả |
| --- | --- |
| `npx vitest run tests/orb` | ✅ 5 tệp, **138 test** đạt (mô hình, máy trạng thái có chuỗi ngẫu nhiên có seed, hình học/DPI/đa màn hình/tọa độ âm, điều khiển cửa sổ bằng mock + timer giả, placement `hold`, `OrbReport`, đầu dò trợ lý, dựng tĩnh `Orb`, i18n, cổng thiết kế riêng) |
| Cổng liên quan (CÓ áp bản vá tích hợp): `tests/design-gates a11y integrate rails placement island-views island-css hardening security supply perf audio barge` | ✅ 552 + 812 test đạt (không chạy toàn bộ vitest theo luật) |
| `npm run typecheck` (không bản vá) | ✅ sạch |
| E2E cô lập `e2e-orb.mjs` (app thật, màn hình 125 %, vùng làm việc 1536×864) | ✅ **28/28**: cửa sổ co đúng 104×104, vùng bấm 64 ≥ 44, Orb ở giữa, không chữ/svg, có aria-label, sóng chạy, bấm → bung đúng chỗ cũ, vào lại được, `orb:enter` neo cạnh phải dính đúng mép, neo rác → mặc định, `orb:report` từ chối khóa lạ, kéo→thả không bung + nhớ neo, rê ngang không bung / rê dừng bung, không ngoại lệ JS, thoát êm `Browser.close` |
| E2E `e2e-orb-assistant.mjs` | ✅ **16/16**: đối chứng (trợ lý rảnh → cây trợ lý gỡ như cũ); đang nghe → cây `AssistantView` GIỮ NGUYÊN (cùng nút DOM có đánh dấu, không dựng lại), cửa sổ vẫn 104×104, phần giữ lại `visibility:hidden`; Orb theo pha nghe→nói→nghĩ; hết việc → gỡ sau 2,5 s; bấm Orb khi đang nói → cây cũ còn nguyên |
| Chống nháy ở tầng renderer | ✅ mỗi khung hình ghi độ phủ nhìn thấy = 1−(1−opacity island)(1−opacity Orb): **vào orb min = 1,00** (n=134 khung, không khung nào trống); **ra khỏi orb min = 0,57** (n=132; chỉ là đoạn mờ chéo 140 ms, không có khung trống) |
| Hình: nghỉ, thông báo 1–4, nghe 0/0,5/0,9, nói (4 mẫu thời gian), nghĩ × nền tối/sáng/trung × DPR 1, 2, 3, 4 × chuyển động/giảm chuyển động | ✅ đã xem bằng Read; chỉnh nhiều vòng (xem 5) |

### Đo CPU (cây tiến trình app, `cpu-orb.mjs`, cửa sổ 10–15 s, % của MỘT lõi, máy này: màn 144 Hz, app tắt tăng tốc phần cứng nên vẽ phần mềm)
| Trạng thái | Bản đầu (CSS keyframes) | Bản cuối (1 bộ hẹn giờ JS) |
| --- | --- | --- |
| Pill nghỉ (đối chứng) | 0,6–2,3 | 0,6–1,3 |
| Orb nghỉ (thở) | **21,1** | **2,8–3,3** (8 khung/giây; một lần đo 12 khung/giây ra 2,8 và 5,7 → nhiễu ±2) |
| Orb thông báo 1 / 4 | 22,0 / 25,2 | ~4,7 / ~10,4 (15 / 20 khung/giây) |
| Orb nghe / nói / nghĩ | 37,1 / 49,0 / (đo hỏng) | ~9,7 / ~10,5 / ~8,1 (24 / 24 / 20 khung/giây) |
| Orb giảm chuyển động (mọi trạng thái) | — | **0,15–0,9** (≈ 0: không timer, không khung) |

Bài học đo được (giả định sai đã sửa): tôi tin CSS keyframes chạy trên compositor là gần như miễn phí. Sai: ở màn 144 Hz + vẽ phần mềm, MỖI hoạt ảnh CSS liên tục kéo bộ ghép lớp chạy 144 khung/giây (chỉ riêng quầng sáng 16 %, chỉ riêng thở 22 %); `steps()` chỉ giảm còn ~10–13 % vì các hoạt ảnh lệch pha nhau nên hợp lại vẫn nhiều khung. Giải pháp: bỏ hết keyframes, một `setTimeout` duy nhất ghi mọi lớp trong cùng một lần ở số khung/giây tự chọn theo trạng thái (ghi đúng transform/opacity, chỉ ghi khi giá trị đổi, dừng khi cửa sổ ẩn). Mỗi khung/giây tốn xấp xỉ 0,3–0,4 % một lõi. Một lần đo "orb nghĩ = 0,58 %" ở bản đầu là số đo hỏng (không lặp lại được) và đã bị loại.

## 4. Giới hạn (nói thẳng)
- ⚠️ Nháy ở mức HỆ ĐIỀU HÀNH khi Windows đổi cỡ cửa sổ trong suốt chưa kiểm bằng chụp màn hình thật (CDP chỉ thấy nội dung trang). Đã giảm rủi ro bằng thiết kế (đổi cỡ lúc đĩa còn hiện hoặc lúc không còn gì hiện, đo độ phủ ở trên) nhưng chưa có bằng chứng bằng mắt ở tầng DWM.
- ⚠️ Kéo thật bằng con trỏ vật lý chưa chạy (không muốn điều khiển con trỏ của người dùng); đã kiểm: logic kéo/thả/snap ở bộ điều khiển bằng mock (timer giả, đa màn hình, kẹp biên), và chuỗi sự kiện chuột CDP → `drag-start` → `drop` ở E2E (main thấy con trỏ đứng yên nên cửa sổ quay lại đúng chỗ neo).
- ⚠️ Nghe/nói thật bằng mic/loa: E2E không có thiết bị mic nên dùng nút giả mang đúng tên lớp mà LiveView phát ra; cây `AssistantView` là THẬT và việc nó KHÔNG bị gỡ là thật. Chưa nói chuyện thật với trợ lý khi đang là orb.
- ⚠️ Chưa thử nhiều màn hình thật (chỉ máy 1 màn hình): đa màn hình/DPI khác nhau/tọa độ âm được kiểm bằng test thuần + mock.
- ⚠️ Chưa có bản vá tích hợp được áp trong nhánh này (xem 6): nếu chưa áp, `window.island.orb` không tồn tại → renderer tự rơi về vẽ Orb ngay trong cửa sổ lớn (thiết kế để vẫn dùng được: không thu cửa sổ, dò chuột theo hình tròn; nhánh này chỉ được kiểm bằng test máy trạng thái `windowed=false`, CHƯA chạy E2E).
- Chưa làm: di chuyển Orb bằng phím mũi tên (cửa sổ island `focusable:false` nên bàn phím không tới được Orb nếu không có phím tắt toàn cục); không có menu ngữ cảnh riêng cho Orb.
- Rê-dừng 650 ms có thể bung ngoài ý muốn nếu chuột dừng đúng trên Orb; có thể nâng ngưỡng nếu người dùng phàn nàn.
- Số đo CPU phụ thuộc máy; nhiễu ±2 điểm % giữa các lần.

## 5. Nhật ký thiết kế (giả định sai / đã sửa)
- Bản đầu giống một nút bóng loáng (viền tròn cứng, vệt gloss hình lưỡi liềm) → thay bằng 2 "thân củ khoai" gradient tròn xoay ngược chiều nhau cho đường viền hữu cơ + 2 vệt sáng mềm bên trong; bỏ lớp bóng tối `sorb-shade` (gây "thấu kính" tối bên trong); gradient tuyến tính của thân gây viền đôi → dùng radial đối xứng quay.
- Giảm chuyển động: ban đầu thông báo 1 và 2 gần như không khác trạng thái nghỉ → tăng độ sáng viền theo mức và dày viền từ mức 2.
- Làm tròn theo điểm vật lý có thể đẩy cạnh dưới tràn 0,4 px ra ngoài vùng làm việc ở 125 % → `anchorBounds` hạ xuống (floor) khi vượt; có test không sai số.
- Một lần kiểm tra E2E đầu tiên lệch tâm ngang 2 px (cửa sổ island 660 vs 104 làm tròn khác nhau) — dung sai ≤ 4 px là đúng bản chất (làm tròn theo điểm vật lý), không phải lỗi.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Áp bản vá nhỏ cho 4 tệp dùng chung** (tôi không được sửa): `git apply NOTES/ux-smart-ui-integration.patch` (đã kiểm `git apply --check` đạt trên nhánh này; chạy E2E và các cổng với bản vá áp → đạt).
   - `src/main/index.ts`: tạo `createIslandOrb({ getWindow, restoreIsland: () => ctx.placement?.refresh(), log })`, `bindOrb(...)`, và truyền `hold: () => orbWin.active`, `onHeld: () => orbWin.reapply()` vào `createIslandPlacement` (placement không được đặt lại cỡ island khi đang ở orb; màn hình đổi thì orb tự đặt lại theo neo).
   - `src/main/features/index.ts`: thêm `{ id: "orb", prefixes: ["orb:"], register: orbF.register }`.
   - `src/main/preload.ts`: thêm `"orb"` vào `NAMESPACES` (và `"smart"` do ux-smart-core yêu cầu); `src/renderer/global.d.ts`: thêm `| "orb"` (và `"smart"`). Test `tests/rails/ipc-registry` yêu cầu hai danh sách khớp nhau.
2. **Nối `smart:*`**: renderer đọc `window.island.smart` (`invoke("get")`, `on("state", cb)`, `invoke("expand")`). Chưa có namespace thì Orb luôn ở chế độ thường. Ngữ nghĩa tôi đã làm: bấm Orb → renderer GIỮ một ghi đè cục bộ (island bung) cho tới khi `smart.mode` đổi lần nữa, đồng thời gọi `smart:expand` để main cũng ghi nhận; nếu main vẫn trả `mode:"orb"` ngay sau đó thì island vẫn bung nhờ ghi đè cục bộ — ux-smart-core nên coi `smart:expand` là "người dùng chủ động bung, đừng đẩy `orb` lại trong một khoảng trễ".
3. **ux-smart-core nên đăng ký `onOrbReport(cb)`** (từ `src/main/features/orb.ts`): renderer là NGUỒN DUY NHẤT cho các tín hiệu `pinned`, `expanded`, `assistantLive`, `assistant` (nghe/nói/nghĩ thật kể cả TTS), `orbShown` — main không biết trợ lý đang nói hay người dùng vừa bỏ ghim lúc đang nói chuyện. Kiểu: `OrbReport` trong `src/core/orb-report.ts` (kênh `orb:report`, kiểm chặt khóa lạ).
4. **`SmartState.assistant/level` do main tính sẽ thiếu TTS/mic** — Orb ưu tiên giá trị lấy từ DOM của giao diện trợ lý khi khác `idle`, rồi mới dùng giá trị từ main. Về lâu dài nên để `AssistantView` phát một sự kiện/hook hoạt động (pha + mức) thay cho việc tôi đọc tên lớp CSS (`.ai-live`, `.ai-orb.<pha>`, `--lv`, `aria-busy`); có test canh nên đổi tên sẽ báo đỏ. Tôi không sửa các tệp trợ lý.
5. **Xung đột cần quyết**: `peeks.avoidFullscreen` ẩn CẢ cửa sổ island khi phát hiện toàn màn hình; nếu quy tắc "game → orb" của smart-core muốn Orb hiện trong game thì phải loại trừ Orb khỏi quy tắc ẩn đó (hoặc ưu tiên smart-core). Cũng cần kiểm `setContentProtection` áp cho cửa sổ orb (chung `BrowserWindow`, nên tự có).
6. **Phím tắt toàn cục để bung Orb**: cửa sổ island `focusable:false` nên người dùng bàn phím không Tab tới Orb được; đường dùng bàn phím là phím tắt toàn cục hiện có — nên nối nó với `smart:expand` khi đang ở orb.
7. **Tùy chọn**: đăng ký `src/renderer/i18n/orb.ts` vào `NAMESPACES` của `i18n.ts` nếu muốn dùng `t("orb.*")` (hiện Orb dùng `orb/labels.ts` tự chứa nên không bắt buộc). Sự kiện cửa sổ `ai:smart-preview` (detail: `Partial<SmartState>`) chỉ để xem thử/kiểm thử bằng CDP, không đi qua IPC.
8. **Dọn dẹp**: khi chạy lại hồi quy hình ảnh, nhớ `tests/orb/tools/shoot.mjs` dùng sự kiện xem thử ở trên; `cpu-variants.mjs` chỉ là công cụ tối ưu, có thể xóa nếu không cần.
