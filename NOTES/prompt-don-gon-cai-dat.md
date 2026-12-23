# PROMPT: Dọn gọn và chuẩn hóa Cài đặt + giao diện Agent Island

> Dán toàn bộ file này vào một phiên AI mở tại thư mục dự án.

## 0. Vai trò và mục tiêu

Bạn là kỹ sư kiêm nhà thiết kế sản phẩm cho **Agent Island** (Dynamic Island trên Windows: Electron, React, TypeScript). App đã phình to: Cài đặt có hơn 20 trang, 22 công tắc tính năng, nhiều chữ giải thích và nút trùng lặp.

Mục tiêu: **bớt đi, không thêm vào**. Người dùng mở Cài đặt phải tìm được thứ cần trong vài giây, mỗi việc chỉ nằm ở một chỗ, không có thông tin hay nút thừa, và giá trị mặc định là lựa chọn tốt nhất cho đa số người để họ không phải chỉnh gì.

Trao đổi, ghi chú, commit bằng tiếng Việt.

## 1. Xem trước khi kết luận

1. Đọc `README.md`, `docs/features.md`, `OWNERSHIP.md`, `NOTES/design-system.md`, `NOTES/ui-settings.md`, `NOTES/ux-set-*.md`.
2. Đọc mã, bắt đầu từ: `src/renderer/Settings.tsx`, `settings-model.ts` (nhóm và thứ tự trang), `settings-modules.ts` (công tắc tính năng), `settings-tabs/`, `*/…Settings*.tsx`, `tabs-registry.ts`.
3. Chạy app với dữ liệu cô lập (`AGENT_ISLAND_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `--user-data-dir` tạm), mở từng trang và từng tab island, chụp ảnh. Không đụng bản đã cài và dữ liệu thật. Ảnh cũ trong `docs/audit-shots` có thể không còn đúng.
4. Ghi chú có thể cũ: luôn đối chiếu với mã hiện tại.

## 2. Kiểm kê và đánh giá (chưa sửa gì)

Lập `NOTES/don-gon/kiem-ke.md`. Mỗi trang, nhóm, hàng cài đặt, nút, công tắc, dòng chữ, badge, tab island là một dòng:

| Vị trí | Là gì | Ai cần, bao lâu một lần | Trạng thái (chạy được / lỗi / chưa kiểm) | Đề xuất | Lý do |

Đề xuất chỉ nhận một trong: **Giữ · Gộp vào … · Chuyển sang Nâng cao · Viết ngắn lại · Tự động hóa (bỏ tùy chọn) · Xóa**.

Câu hỏi để quyết định:
- Nếu bỏ đi, người dùng bình thường có nhận ra không?
- Có chỗ khác làm cùng việc này không?
- Có thể chọn sẵn giá trị tốt thay vì bắt người dùng chọn không?
- Dòng chữ này giúp ra quyết định, hay chỉ lặp lại nhãn?
- Tính năng này có chạy thật không (xem cột ⚠️ trong `docs/features.md`)?

## 3. Những chỗ cần soi trước (đã thấy trong mã, hãy kiểm lại)

- Công tắc "Tùy chỉnh nâng cao" có ở cả chân thanh bên và trang Nâng cao.
- Số phiên bản hiện ở cả chân thanh bên và trang Giới thiệu.
- Gần như hàng nào cũng kèm dòng "Mặc định: …": chỉ nên hiện khi giá trị đã bị đổi, hoặc bỏ.
- Nhiều mô tả dài, có chi tiết kỹ thuật (MB RAM, mili giây, giải thích nội bộ).
- Trang "Thông báo & tập trung" chứa cả ngưỡng CPU/RAM và thư mục ghi chú: sai chỗ.
- Trang Giao diện trộn chủ đề, kính lỏng (xem trước + 3 thanh trượt + nút đặt lại riêng) và hành vi island.
- Công tắc tính năng ở một trang, còn tùy chọn của tính năng đó nằm ở trang khác.
- Tính năng đang tắt vẫn có thể còn trang hoặc hàng cài đặt.
- "Đặt lại mục này" trên nhiều trang, thêm "Đặt lại tất cả".
- Các trang gần nhau về ý nghĩa: Giới thiệu / Cập nhật; Nâng cao / Sức khỏe / Khắc phục sự cố; Công cụ / Live / Smart; Thông báo / Hộp thư / Peeks.
- Ứng viên xem xét bỏ hoặc ẩn: Trò chơi nhỏ, Học tập, Chip tiến trình, Live Activity và các tích hợp (Jira, Linear, OBS, Home Assistant, CI), Âm thanh (trùng Điều khiển nhanh), Gương webcam.

## 4. Nguyên tắc bố cục

- Đích: **tối đa khoảng 8 trang**, không chia nhóm nếu không cần. Gợi ý: Chung · Giao diện · Tính năng · Thông báo · Trợ lý & Agent · Phím tắt · Riêng tư · Giới thiệu. Được đề xuất cách khác nếu có lý do rõ.
- Tùy chọn của một tính năng nằm ngay dưới công tắc của nó, chỉ hiện khi đang bật.
- Thứ hay dùng ở trên; thứ hiếm dùng và kỹ thuật vào một mục Nâng cao thu gọn.
- Mỗi hàng: một nhãn ngắn, tối đa một câu mô tả (bỏ nếu nhãn đã đủ rõ).
- Mỗi trang cuộn ít nhất có thể; không lặp tiêu đề trang, tiêu đề nhóm và nhãn hàng bằng cùng một chữ.
- Trên island: chỉ hiện thông tin người dùng cần hành động hoặc đang theo dõi. Trạng thái rỗng thì ẩn tab/thẻ thay vì hiện lời giải thích.
- Giữ token và phong cách sẵn có (`src/renderer/design/`). Không thiết kế lại từ đầu.
- Skill nên dùng: `impeccable` (critique, distill, clarify), `ui-ux-pro-max`, `code-simplification`.

## 5. Điểm dừng: chờ tôi duyệt

Sau mục 2–4, gửi `NOTES/don-gon/de-xuat.md`:
1. Sơ đồ Cài đặt trước và sau (cây trang → nhóm → hàng).
2. **Danh sách tính năng đề nghị xóa hẳn**: mỗi mục ghi mất gì, xóa file nào, giảm bao nhiêu dòng/RAM (chỉ ghi số đã đo), người đang bật thì sao. Đánh số để tôi trả lời "xóa 1, 3, 5".
3. Ảnh hoặc bản phác các trang mới.

Rồi **dừng lại chờ tôi**. Chưa được xóa tính năng nào trước khi tôi duyệt.

## 6. Thực hiện

- Làm trên nhánh/worktree riêng từ `main` mới nhất. Không đụng worktree của phiên khác.
- Việc thừa rõ ràng (chữ lặp, nút trùng, hàng đặt sai chỗ): làm luôn sau khi duyệt đề xuất chung.
- Xóa tính năng nghĩa là xóa sạch: giao diện, tab, IPC, module chạy nền, tiến trình phụ, khóa i18n, phím tắt, CSS, test, tài liệu, thư viện không còn dùng. Không để lại công tắc chết hay mã không ai gọi.
- Cấu hình cũ của người dùng phải nạp được bình thường: khóa bị bỏ thì bỏ qua êm, giá trị đã chọn được chuyển sang chỗ mới. Không xóa ghi chú hay dữ liệu người dùng tạo ra. Có test cho việc này.
- Liên kết cũ (`#voice`, `#codex`…) và ô tìm kiếm cài đặt phải trỏ đúng chỗ mới.
- Không làm yếu bảo mật và riêng tư để cho gọn: thẻ xin quyền, cảnh báo lệnh nguy hiểm, đồng ý trước khi gọi mạng phải giữ.
- Giá trị mặc định: nhẹ, riêng tư, ít làm phiền. Mỗi mặc định muốn đổi thì liệt kê trong đề xuất kèm lý do.
- Commit nhỏ theo từng nhóm việc.

## 7. Kiểm chứng và báo cáo

- Chạy `npm run typecheck`, `npm run build`, `npm run test:win`, `npm run qa`, `npm run e2e`, `npm run layout:pages`, `npm run visual`. Ảnh chuẩn chỉ cập nhật sau khi đã mở xem từng ảnh khác biệt. Không tắt hay nới test để cho xanh.
- Xem lại từng trang còn lại: tiếng Việt và Anh, sáng và tối, màn hình 125%, chỉ dùng bàn phím.
- Kiểm tra: mọi nút còn lại đều có tác dụng thật.
- `NOTES/don-gon/bao-cao.md`: đã xóa/gộp/chuyển gì; số trang, số hàng, số công tắc trước và sau; ảnh trước/sau; lệnh đã chạy và kết quả; **những gì chưa kiểm được**.

Không báo "xong" nếu chưa chạy lệnh và thấy kết quả. Không push, mở PR, merge hay cài đè lên máy tôi khi chưa được bảo.
