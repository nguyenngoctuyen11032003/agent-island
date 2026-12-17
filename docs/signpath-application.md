# Hồ sơ xin chứng chỉ ký mã miễn phí (SignPath Foundation)

> **Tài liệu này CHỈ chuẩn bị hồ sơ. Chưa nộp đơn.** Việc nộp đơn, tạo tài khoản SignPath, bật MFA, chọn người phê duyệt là việc của **chủ dự án** (cần danh tính thật của họ). Đừng điền thông tin thật vào kho công khai ngoài những gì đã nêu ở `CODE_SIGNING_POLICY.md`.

## Nguồn đối chiếu

Các điều kiện dưới đây lấy từ trang điều khoản của SignPath Foundation, đọc ngày 2026-12-18: <https://signpath.org/terms> (trang tự ghi là bản **nháp**, nên có thể đổi). Biểu mẫu đăng ký ở <https://signpath.org/apply> (tải bằng JavaScript; người viết tài liệu không đọc được nội dung biểu mẫu nên **các trường biểu mẫu cụ thể chưa được xác minh**). Cách nối GitHub Actions: <https://docs.signpath.io/trusted-build-systems/github>. **Trước khi nộp, chủ dự án đọc lại các trang này**: điều kiện có thể đã thay đổi.

## Checklist đủ điều kiện

Cột "Hiện trạng" ghi trung thực: ✅ đã có và kiểm được trong kho, ⚠️ chưa chắc/cần chủ dự án làm, ❌ chưa có.

| # | Điều kiện (theo SignPath Foundation) | Hiện trạng | Ghi chú / việc phải làm |
|---|---|---|---|
| 1 | Không chứa mã độc/chương trình không mong muốn | ✅ | Mã công khai, không telemetry. Chủ dự án tự cam đoan. |
| 2 | Giấy phép mã nguồn mở được OSI phê duyệt, **không song song giấy phép thương mại** cho mọi thành phần | ✅ | GPL-3.0-or-later (`LICENSE`). `scripts/check-licenses.mjs` kiểm phụ thuộc tương thích (chạy trong CI). Không đổi sang song song giấy phép thương mại. |
| 3 | Không có thành phần độc quyền/không mở | ⚠️ | Phụ thuộc đi kèm đều MIT/ISC/Apache/… (xem `THIRD_PARTY_NOTICES.md`). Electron kèm Chromium/Node theo giấy phép riêng, mã mở. Chủ dự án xác nhận không có tệp nhị phân tự đóng gói nào khác (icon `build/*` do `scripts/make-icon.mjs` sinh ra). |
| 4 | Dự án được duy trì tích cực | ⚠️ | Có lịch sử commit liên tục; chủ dự án cần sẵn sàng giải thích. |
| 5 | **Đã phát hành** ở đúng dạng sẽ được ký | ⚠️ | Có bản `v0.1.0` (chưa ký). Nên có ít nhất một bản phát hành công khai từ `release.yml` trước khi nộp. Số bản tối thiểu SignPath yêu cầu: **chưa xác minh**. |
| 6 | Chức năng được mô tả trên trang tải xuống / trang ứng dụng | ✅ | `README.md` mô tả đầy đủ; trang Release có ghi chú. |
| 7 | Có mục **Code signing policy** với vai trò thành viên + chính sách riêng tư (hoặc liên kết) trên trang chủ dự án | ⚠️ | `CODE_SIGNING_POLICY.md` đã soạn, còn chỗ `<tên>` cho chủ dự án điền; thêm liên kết vào README khi nộp. |
| 8 | Dòng ghi công "Free code signing provided by SignPath.io, certificate by SignPath Foundation" trên trang chính/trang tải | ❌ (cố ý) | Để dạng chú thích trong `CODE_SIGNING_POLICY.md`. **Chỉ bật khi được duyệt và có bản ký thật.** |
| 9 | **MFA** cho mọi thành viên, ở cả SignPath **và** kho mã nguồn | ⚠️ | Chủ dự án bật MFA GitHub (Settings › Password and authentication); bật khi tạo tài khoản SignPath; thành viên khác cũng phải bật. Có thể bắt buộc ở cấp tổ chức GitHub. |
| 10 | Vai trò **Authors / Reviewers / Approvers**; mỗi yêu cầu ký được duyệt tay bởi người cả nhóm tin cậy | ⚠️ | Chủ dự án chọn người và điền vào `CODE_SIGNING_POLICY.md`. Nên bật bảo vệ nhánh `main` (bắt buộc PR + duyệt). |
| 11 | Xác minh danh tiếng và quyền kiểm soát dự án (do SignPath Foundation thực hiện) | ⚠️ | Chủ dự án chứng minh sở hữu kho (chính tài khoản GitHub), có sao/người dùng/issue nếu có. Trang điều khoản không nêu xác minh danh tính cá nhân; biểu mẫu có thể hỏi. |
| 12 | Chỉ ký phần mềm do chính nhóm phát triển và duy trì; mọi bản phát hành duyệt thủ công | ✅ | `release.yml` chỉ ký trình cài build từ kho này; Approver duyệt từng lần. |
| 13 | Build **tự động**, tích hợp với kho, binary đến trực tiếp từ mã đã commit (trusted build) | ✅ | `release.yml` chạy trên runner GitHub từ tag, đã có bước SignPath có điều kiện. *(Yêu cầu này do nguồn thứ ba và trang SignPath nêu chung; điều khoản chính thức nêu "we verify that the binary was built from your open source repository".)* |
| 14 | Chấp nhận: SignPath Foundation có quyền tạm dừng/thu hồi chứng chỉ khi vi phạm; không chịu trách nhiệm về thiệt hại; nhóm phối hợp điều tra khiếu nại | ⚠️ | Chủ dự án đọc và chấp nhận điều khoản khi nộp. |

## Thứ chủ dự án PHẢI làm (agent không làm thay được)

1. Quyết định ai giữ vai trò Author/Reviewer/Approver; **điền tên** vào `CODE_SIGNING_POLICY.md` (thay `<tên>`, `<tài-khoản-github>`); bật MFA cho từng người.
2. Bật bảo vệ nhánh `main` (PR bắt buộc, ít nhất 1 người duyệt) và bật *Private vulnerability reporting* để `SECURITY.md` hoạt động.
3. Phát hành ít nhất một bản công khai từ `release.yml` (chưa ký cũng được) để có "bản đã phát hành".
4. Đọc lại <https://signpath.org/terms> và điền biểu mẫu <https://signpath.org/apply>. Đơn do chủ dự án nộp bằng tài khoản của họ.
5. Sau khi được duyệt, trong SignPath:
   - tạo **Project** (slug) + **Artifact Configuration** gốc `zip-file` chứa một `pe-file` là `Agent-Island-Setup-*.exe` (workflow tải trình cài lên dạng zip nên gốc phải là `zip-file`);
   - tạo **Signing Policy** (slug), đặt Approver, và **liên kết "trusted build system" GitHub.com** với Project;
   - cài **SignPath GitHub App** vào kho (để ghi nhật ký kiểm toán) nếu SignPath yêu cầu;
   - tạo **API token** cho người có quyền *submitter* (không dùng token của Approver).
6. Trong kho GitHub (Settings › Secrets and variables › Actions), đặt:
   - **Secret** `SIGNPATH_API_TOKEN`;
   - **Variables** `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`.

   Khi đủ cả bốn, bước ký trong `release.yml` tự chạy ở tag kế tiếp (không cần sửa workflow). Thiếu một thì bị bỏ qua và ghi chú phát hành ghi "CHƯA ký".
7. Phát hành thử một tag **pre-release** (`vX.Y.Z-rc.1`), kiểm bước ký, tải trình cài về và xem Properties › Digital Signatures. Lúc này mới bỏ chú thích dòng ghi công trong `CODE_SIGNING_POLICY.md`, thêm vào README và trang tải.

## Giới hạn cần biết

- SignPath ký **trình cài** (`Agent-Island-Setup-*.exe`). `Agent Island.exe` bên trong gói NSIS **không** được ký riêng bởi cấu hình hiện tại. Windows vẫn kiểm chữ ký trình cài; nếu muốn ký cả `.exe` lẫn trình cài thì cần Artifact Configuration nhiều tầng và ký `win-unpacked` trước khi đóng NSIS (việc thêm, chưa làm).
- Đã bật SignPath mà ký lỗi/từ chối: job **thất bại** (không âm thầm phát hành bản chưa ký).
- Hiện không có tài khoản/chứng chỉ SignPath nào, nên bước ký **chưa từng chạy thật**: chỉ kiểm cú pháp, tên đầu vào theo `action.yml` của `signpath/github-action-submit-signing-request` v3.3 và điều kiện bỏ qua (test `tests/supply`).
- Tự khởi tạo chứng chỉ tự ký không giải quyết SmartScreen (chỉ chứng chỉ được tin cậy mới tạo danh tiếng); đừng làm.
