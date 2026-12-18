# ux-set-assist — trang Cài đặt "Trợ lý AI" (UX-A)

Nhánh `feat/ux-set-assist` (rẽ từ `feat/ux-set-frame`). Vùng: `settings-tabs/{assistant-core,voice-core,assistant}.tsx`, `i18n/assistant.ts`, `assistant/SafetyPanel.tsx`, `MicTest.tsx`; thêm mới `settings-tabs/assistant-data.ts`, `settings-tabs/assistant-settings.css`, `tests/assistant-ui/settings-page.test.ts`.

## ĐÃ LÀM
Trang gồm 3 Group (mốc `connect` · `voice` · `hotkeys` cho thanh nhảy; mốc `voice` do Settings.tsx đặt như cũ):

1. **Kết nối & model** (`AssistantCore`, hàm thuần; hàng cần hook là thành phần LÁ nằm trong `children` của `Row` nên tìm kiếm vẫn thấy từng hàng):
   - MỘT hàng **Nhà cung cấp**: thẻ Claude + Codex, mỗi thẻ: trạng thái thật (`chat:providers`), phiên bản, chip "Mặc định", ô đường dẫn (TextIn, kiểm tuyệt đối ngay tại chỗ, không lưu nếu sai), "Tìm thấy: <binaryPath>", "Kiểm tra lại". Bỏ hàng "Claude CLI" trùng và hai hàng đường dẫn rời.
   - **Cách kết nối Claude** (CLI/API) ghi rõ "chỉ áp cho Claude"; khóa (kèm giải thích) khi provider mặc định là Codex; hàng API key chỉ có ở chế độ API; nút "Tải model từ API key" nằm trong hàng Model (chỉ ở chế độ API).
   - MỘT hàng **Model mặc định** — nguồn sự thật duy nhất (xem dưới). Kèm tự chọn model, hiện token/chi phí (localStorage `usePrefs`), model đã ghim (hàng chỉ có khi đã ghim).
   - Tra web, kèm trạng thái agent, ngữ cảnh hộp thư, token/ngày, timeout, "Quyền hạn thực sự của CLI" (SafetyPanel `embedded` trong hàng stack, bỏ tiêu đề kép), xóa lịch sử (ConfirmButton).
2. **Giọng nói** (`VoiceCore`, MỘT Group, tiêu đề phụ `h4.asx-sub`): **Nghe** (nhận dạng + nút Tải về gộp một hàng, micro, lọc ồn, thử mic, ngôn ngữ nói) → **Nói** (giọng đọc Piper: trạng thái + Tải/Nghe thử/Gỡ gộp một hàng; đọc to; nói chen ngang) → **Nâng cao** (chất lượng, GPU chỉ khi có NVIDIA, gỡ nhận dạng chỉ khi đã cài). Hết hai hàng "Trạng thái" trùng tên.
3. **Phím tắt trợ lý** (`AssistantHotkeys`, tab `assistant.tsx` + `index` để tìm kiếm): MỘT hàng "Phím mở trợ lý và nói" cho xem phím đang đặt (chỉ đọc) + nút "Mở trang Phím tắt" (`app:settings #hotkeys`); KHÔNG có ô nhập phím. Module Trợ lý tắt → hàng thông báo + nút "Bật module Trợ lý" (đặt `modules.assistant`).

### Model mặc định — một nguồn sự thật (`assistant-data.ts`, logic thuần có test)
Trước: `assistantModel` (lõi) và "Model mặc định" (localStorage) là hai nơi độc lập. Nay một hàng; hiển thị = lựa chọn của khung chat (`prefs.model`, vì khung chat chỉ ghi localStorage khi người dùng chọn model), mỗi lần đổi ghi ĐỒNG THỜI: prefs, `features.assistant.provider` + `models[provider]`, và với Claude cả `assistantModel` (chế độ API + tương thích). Khi mở trang / khi khung chat đổi model, hiệu ứng `syncPatch` vá main cho khớp nếu lệch. Di trú nhẹ một lần: localStorage chưa có khóa `model` mà main đã có model cụ thể → lấy model đó (người đã chọn "Tự động" thì không bị ghi đè). "Tự động" không đổi main (hỏi nhanh/giọng/lịch dùng model của provider mặc định).

CSS riêng: `settings-tabs/assistant-settings.css` (lớp `asx-*`, chỉ token, mọi khoảng cách qua `gap`/`--ai-sp-*`); import từ các thành phần dùng nó.

## ĐÃ CHẠY THẬT (app cô lập, CDP, thư mục tạm, PATH rút gọn; ảnh xem bằng mắt)
Kịch bản `ua-func` (ở scratchpad, không đưa vào repo): 40 kiểm tra (thật) + 35 (cờ `AGENT_ISLAND_MOCK_CHAT=1` cho phần tạo hội thoại) — chạy lại 3 lần liên tiếp đều đạt (lần đầu có 1 lần chập chờn do hạ tầng: trang CDP không có focus nên blur không bắn; đã bật `Emulation.setFocusEmulationEnabled`).
- ✅ Cấu trúc: đúng 3 Group, một hàng Nhà cung cấp, một hàng Model mặc định, không còn "Claude CLI"/"Trạng thái" trùng; voice đúng thứ tự Nghe → Nói → Nâng cao.
- ✅ Nhà cung cấp: đặt đường dẫn tới bản `claude.exe`/`codex.exe` GIẢ (bản sao node.exe trong thư mục tạm) → lưu `features.assistant.*Path`, trạng thái chuyển "Sẵn sàng · v24.19.0" + "Tìm thấy: …"; đường dẫn tương đối bị từ chối tại chỗ và KHÔNG lưu; "Kiểm tra lại" chạy.
- ✅ Model mặc định: chọn Claude → prefs + `features.assistant` + `assistantModel` khớp; chọn Codex → provider=codex, chip "Mặc định" chuyển sang Codex, "Cách kết nối" khóa + giải thích; giả lập khung chat đổi `localStorage` → main tự khớp lại; chọn Tự động.
- ✅ CLI↔API: hàng API key hiện/ẩn đúng; nút tải model khóa khi chưa có key.
- ✅ Lưu thật (đọc lại `settings:get`/localStorage): tra web, hộp thư, timeout, token/ngày, tự chọn model, hiện chi phí, đọc to, nói chen ngang, lọc ồn, ngôn ngữ nói, chất lượng nhận dạng.
- ✅ Xóa lịch sử (mock chat: tạo hội thoại, bấm 2 lần → còn 0). Module tắt → thông báo + nút bật chạy; liên kết mở đúng trang Phím tắt. Tìm kiếm: "chen ngang", "nhà cung cấp", "phím mở trợ lý", "thời gian chờ" ra đúng hàng và mở đúng trang.
- ✅ Bố cục (ảnh): vi tối 100%, en sáng 100%, vi tối 200% — khoảng cách đều, hàng thẳng, không dính/trống bất thường. Đã sửa khi chụp: nhãn "Chỉ đọc" của khối quyền CLI giãn hết bề ngang; thẻ nhà cung cấp dính nút "Kiểm tra lại"; ô chọn mic bị cắt tên ở chữ ≥150% (lớp `asx-mic`).
- ✅ Không ngoại lệ JS trong cửa sổ Cài đặt.
- ⚠️ KHÔNG kiểm chạy thật (cần mạng/mô hình lớn, không giả): tải nhận dạng giọng nói (1,3 GB) và giọng Piper (~80 MB) và hệ quả của chúng — **Thử mic** (nút khóa khi chưa cài; chỉ kiểm trạng thái khóa + giải thích + danh sách mic thật), **Nghe thử/Gỡ** giọng đọc, thanh tiến trình tải, GPU lỗi. Mã các nhánh đó giữ nguyên logic cũ, chỉ đổi chỗ đặt.
- ⚠️ Chế độ API (lưu key, "Tải model từ API key") không chạy thật (cần khóa + mạng); chỉ kiểm giao diện (hàng API key, nút khóa khi chưa có key).
- ⚠️ Provider "đăng nhập": bản CLI giả không trả trạng thái đăng nhập nên chỉ thấy "Sẵn sàng" (không thấy nhánh "Chưa đăng nhập" + lệnh login ở app thật).
- ⚠️ Chữ 150%/sáng 150% chỉ chụp 1 lần (đẹp), chưa duyệt từng pixel; chưa chụp DPI 125/150 của hệ điều hành (chỉ chữ 200% qua `textScale`).

Test: `npm run typecheck` ✅; vitest 64 tệp / 775 test (assistant-ui, settings-ui, design-gates, a11y, rails, integrate, barge, voice, priv, cfg, codex) ✅ sau khi sửa. Mới: `tests/assistant-ui/settings-page.test.ts` (21 test: cấu trúc 3 Group, thứ tự Nghe/Nói/Nâng cao, hàng duy nhất, công tắc nói chen ngang nối đúng khóa, logic model một nguồn, di trú, đường dẫn CLI, CSS chỉ token, i18n vi/en). Sửa `tests/settings-ui/frame.test.ts` (của ux-set-frame, chỉ kỳ vọng tên hàng/Group của khối lõi). `tests/barge.test.ts` chỉ kiểm lõi `BargeDetector` nên không đổi; công tắc UI "Nói chen ngang" được kiểm ở test mới. Baseline màu/a11y không đổi (không tăng).

## GIỚI HẠN / LƯU Ý
- Khối Hook Claude Code vẫn đứng GIỮA Giọng nói và Phím tắt trợ lý cho tới khi ux-set-agent bật `HOOK_IN_AGENTS_TAB`.
- Id model của danh mục thật là bí danh (`fable`, `opus`…); model đã đặt kiểu id đầy đủ trước đây (vd `claude-sonnet-5-5`) vẫn hiện (thêm vào ô chọn như giá trị hiện tại) và dùng được.
- Chọn "Mặc định của Claude/Codex" (id rỗng) lưu được ở main nhưng `parsePrefs` (assistant/prefs.ts, vùng assistant-ui) bỏ id rỗng khi nạp lại → hàng hiện "Tự động" sau khi mở lại Cài đặt dù main vẫn dùng mặc định của CLI. Xem YÊU CẦU 2.
- Nội dung `note`/`violations` của khối quyền CLI do main trả (tiếng Việt) nên ở giao diện tiếng Anh các câu đó vẫn tiếng Việt.
- Ghi chú "Cần tải nhận dạng giọng nói ở trên" của Thử mic vẫn đúng (hàng nhận dạng nằm trên).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Settings.tsx (ux-set-frame): thứ tự hiện tại `AssistantCore → sec(voice) → VoiceCore → HookClaude (tạm) → tab` cho ra Kết nối → Giọng nói → Hook → Phím tắt trợ lý; ổn, không cần đổi. Sau khi ux-set-agent đặt `HOOK_IN_AGENTS_TAB = true`, trang sẽ đúng 3 Group.
2. assistant-ui (vùng khác): `assistant/prefs.ts` `ref()` nên chấp nhận `id: ""` (mặc định của provider) để "Mặc định của Claude/Codex" không bị rơi về "Tự động" sau khi nạp lại; khi đó hàng Model mặc định sẽ nhớ đúng.
3. Visual (ux-set-visual): nếu muốn đổi kiểu tiêu đề phụ `h4.asx-sub` (Nghe/Nói/Nâng cao) hay thẻ nhà cung cấp thì sửa trong `settings-tabs/assistant-settings.css` (lớp `asx-*`), không cần động markup.
4. Ảnh chuẩn `docs/visual-baseline`: trang Trợ lý AI đổi hoàn toàn → chạy `npm run visual:update` sau khi gộp nhánh (mình không chụp lại).
