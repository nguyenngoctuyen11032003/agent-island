# Chính sách ký mã (Code signing policy)

> **Trạng thái: CHƯA ký.** Hiện các bản phát hành Agent Island **chưa được ký Authenticode**. Chủ dự án đang chuẩn bị hồ sơ xin chứng chỉ miễn phí cho dự án mã nguồn mở của SignPath Foundation (xem [`docs/signpath-application.md`](docs/signpath-application.md)); **đơn chưa được nộp hoặc chưa được duyệt**. Tệp này mô tả cách dự án SẼ vận hành việc ký khi có chứng chỉ, để khớp yêu cầu của SignPath Foundation. Đừng hiểu nội dung dưới đây là bản phát hành nào đã được ký.
>
> Khi bản phát hành nào được ký thật, ghi chú phát hành của bản đó nói rõ "đã ký" và nhắc lại cam kết này.

## Ghi công

<!-- THÊM SAU KHI ĐƯỢC DUYỆT — bỏ dấu chú thích bên dưới ĐÚNG LÚC bản phát hành đầu tiên được ký thật, và chép cùng dòng này vào README.md và trang tải xuống. Trước đó KHÔNG hiển thị, vì chưa được ký.

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

-->

*(Dòng ghi công của SignPath Foundation sẽ xuất hiện ở đây sau khi dự án được duyệt và bản phát hành đầu tiên được ký.)*

## Phạm vi

Chỉ ký **trình cài Windows (`Agent-Island-Setup-X.Y.Z.exe`) do chính workflow `.github/workflows/release.yml` của kho này build** từ mã nguồn công khai tại tag `vX.Y.Z`. Không ký tệp nào build ở máy cá nhân, không ký phần mềm của bên khác, không ký mã không có trong kho.

Giấy phép dự án: GPL-3.0-or-later (giấy phép mã nguồn mở được OSI phê duyệt), không có thành phần độc quyền, không song song giấy phép thương mại. Phụ thuộc bên thứ ba: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md); mỗi lần phát hành đính kèm SBOM CycloneDX.

## Vai trò

Chủ dự án điền tên người thật (và tài khoản GitHub) vào các chỗ `<tên>` trước khi nộp đơn. Một người có thể giữ nhiều vai trò khi nhóm còn nhỏ, nhưng **người phê duyệt nên khác tác giả** khi có thể; nếu chỉ có một người, nói rõ điều đó trong đơn.

| Vai trò | Ai | Việc |
|---|---|---|
| **Tác giả (Authors)** | `<tên>` (`@<tài-khoản-github>`) | Viết mã, mở PR vào `main`. |
| **Người duyệt (Reviewers)** | `<tên>` (`@<tài-khoản-github>`) | Duyệt mọi PR trước khi gộp; kiểm không có mã lạ, phụ thuộc lạ, thay đổi workflow phát hành. |
| **Người phê duyệt ký (Approvers)** | `<tên>` (`@<tài-khoản-github>`) | Phê duyệt THỦ CÔNG từng yêu cầu ký trong SignPath, sau khi kiểm bản build khớp tag và ghi chú phát hành. Không phê duyệt tự động. |

Mọi thành viên có quyền ghi vào kho hoặc quyền gửi/phê duyệt yêu cầu ký phải bật **xác thực đa yếu tố (MFA)** cho GitHub và SignPath.

## Quy trình ký

1. Người duyệt gộp PR vào `main`; người phát hành đổi `version`, viết `docs/releases/vX.Y.Z.md`, đẩy tag `vX.Y.Z`.
2. `release.yml` build trình cài trên runner GitHub từ đúng commit của tag, rồi tải lên làm GitHub Actions artifact.
3. Bước SignPath gửi artifact đó đi ký. SignPath kiểm artifact đến từ workflow của kho này.
4. Người phê duyệt xem yêu cầu ký trong SignPath và duyệt (hoặc từ chối).
5. Trình cài đã ký được đính kèm Release cùng `SHA256SUMS` và SBOM. SHA-256 và `latest.json` được tính **sau** khi ký.

Nếu thiếu cấu hình SignPath, workflow bỏ qua bước ký và ghi chú phát hành ghi rõ "CHƯA ký".

## Chính sách riêng tư

Agent Island **không gửi telemetry** và không tự gửi dữ liệu của bạn về cho nhóm phát triển. Chương trình chỉ kết nối mạng khi bạn bật một tính năng cần mạng hoặc bấm một nút, và danh sách đầy đủ nằm trong README (mục "Riêng tư và kết nối mạng") cùng [`docs/privacy.md`](docs/privacy.md) (nếu đã có). Việc kiểm tra cập nhật chỉ tải `latest.json` từ GitHub Releases và không gửi định danh của bạn.

Dữ liệu của app nằm trên máy bạn (`~/.agent-island`); bạn xem, xuất, xóa được ở Cài đặt.

## Báo vấn đề, thu hồi

- Nghi ngờ bản đã ký có vấn đề (mã độc, ký nhầm): báo theo [`SECURITY.md`](SECURITY.md). Chúng tôi sẽ nhờ SignPath Foundation thu hồi/ngừng dùng chứng chỉ khi cần và công bố rõ.
- Nếu có khiếu nại về hành vi ứng xử của dự án, nhóm sẽ phối hợp xác minh và điều tra theo yêu cầu của SignPath Foundation.
- SignPath Foundation không chịu trách nhiệm về thiệt hại do phần mềm được ký bằng chứng chỉ của họ.
