# Tích hợp CI: GitHub Actions và GitLab

Connector `ci` hiển thị tiến độ pipeline (đang chạy / thành công / thất bại) trên island.

## Điều quan trọng cần biết trước: webhook không tới được máy bạn

Island chỉ nghe `127.0.0.1`. **Webhook gửi từ internet (GitHub, GitLab.com) không thể tới `127.0.0.1` trên máy bạn**, trừ khi bạn tự dựng đường hầm/chuyển tiếp. Island **không** mở cổng ra ngoài và **không** tự tạo đường hầm. Có ba cách thực tế:

1. **Runner tự lưu trữ (khuyên dùng).** Chạy runner GitHub Actions / GitLab Runner *trên chính máy này* và thêm một bước gọi CLI/HTTP cục bộ, không cần webhook:

   GitHub Actions (`runs-on: self-hosted`, Windows):
   ```yaml
   jobs:
     build:
       runs-on: [self-hosted, windows]
       steps:
         - uses: actions/checkout@v4
         - name: Báo island
           shell: pwsh
           env:
             ISLAND_TOKEN: ${{ secrets.ISLAND_TOKEN }}
             RUN_ID: ${{ github.run_id }}
             REF_NAME: ${{ github.ref_name }}
           run: island push --id "ci-$env:RUN_ID" --title "CI build" --subtitle "$env:REF_NAME" --expires 900
         - run: npm test
         - name: Xong
           if: always()
           shell: pwsh
           env:
             ISLAND_TOKEN: ${{ secrets.ISLAND_TOKEN }}
             RUN_ID: ${{ github.run_id }}
             JOB_STATUS: ${{ job.status }}
           run: island push --id "ci-$env:RUN_ID" --title "CI $env:JOB_STATUS" --tone ${{ job.status == 'success' && 'done' || 'danger' }} --expires 60
   ```

   GitLab (`.gitlab-ci.yml`, runner shell trên Windows):
   ```yaml
   build:
     tags: [windows-local]
     script:
       - island push --id "ci-$CI_PIPELINE_ID" --title "Pipeline $CI_COMMIT_REF_NAME" --expires 900
       - npm test
     after_script:
       - island push --id "ci-$CI_PIPELINE_ID" --title "Pipeline xong" --tone done --expires 60
   ```

   (Giá trị từ ngữ cảnh GitHub như tên nhánh được truyền qua biến môi trường để tránh chèn lệnh. Token đặt trong biến bí mật của CI, không bao giờ trong repo. `island push` đọc `ISLAND_TOKEN`; xem `island help`.)

2. **Bộ chuyển tiếp cục bộ của bạn.** Tự chạy một dịch vụ nhỏ (hoặc đường hầm như dịch vụ bạn tin cậy) nhận webhook công khai rồi gọi `POST http://127.0.0.1:<cổng>/v1/webhook/<provider>` hoặc đẩy activity bằng token plugin. Bạn chịu trách nhiệm bảo mật bộ chuyển tiếp đó (HTTPS, xác thực HMAC); island không kiểm soát nó.
3. **Gọi API từ chính pipeline** (`curl` tới `127.0.0.1`) chỉ có nghĩa khi pipeline chạy trên máy này (trường hợp 1).

## Webhook cục bộ (`POST /v1/webhook/:provider`)

Khi connector `ci` bật, cổng nhận webhook ở route `POST /v1/webhook/:provider` với `provider` là `github` hoặc `gitlab`. Route này **không dùng token plugin**; nó xác thực bằng bí mật riêng của nhà cung cấp, và **không bao giờ nhận yêu cầu không ký** (chưa đặt bí mật = từ chối `unauthorized`):

- GitHub: header `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256 của thân thô, khóa là bí mật webhook của bạn (lưu với khóa `la.ci.github.secret`); sự kiện `X-GitHub-Event: workflow_run` (requested / in_progress / completed).
- GitLab: header `X-Gitlab-Token` khớp bí mật (khóa `la.ci.gitlab.token`); sự kiện *Pipeline Hook*. Lưu ý GitLab dùng token tĩnh (không có chữ ký), chỉ nên dùng khi đường tới island do bạn kiểm soát (loopback).
- Sự kiện khác (ping, push…) bị **bỏ qua** (không phải lỗi). Thân tối đa **64 KB** cho route này (payload `workflow_run` thật thường 20–60 KB, nên route webhook có trần riêng cao hơn 16 KB của API plugin).

Hiển thị: đang chạy là `progress` không xác định (tone `run`; GitLab chờ: `wait`); xong là `status` (tone `done`/`danger`/`warn`/`info` theo kết luận), tự biến mất sau vài phút. Tiêu đề dạng "<trạng thái> · <repo>", phụ đề "<workflow> · <nhánh>". **Không** hiển thị thông điệp commit, tên/email tác giả hay URL. Activity là `private` trừ khi repo/dự án công khai.

Ví dụ trên runner tự lưu trữ, gọi thẳng webhook cục bộ (đã tính HMAC từ `payload.json`):
```bash
curl -sS -X POST http://127.0.0.1:47841/v1/webhook/github \
  -H "X-GitHub-Event: workflow_run" -H "X-Hub-Signature-256: sha256=<hmac>" \
  --data-binary @payload.json
```
Bí mật webhook nhập ở trang cài đặt (`la:setSecret`), không hiện lại giá trị đã lưu.

## Cấu hình

Trong Cài đặt › Live Activity › Tích hợp › CI (`la.integrations.ci`):

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `github` | bool | `true` | Nhận sự kiện GitHub. |
| `gitlab` | bool | `true` | Nhận sự kiện GitLab. |

## Quyền và token cần

- Không cần token dịch vụ bên kia: island **nhận** webhook, không gọi API của GitHub/GitLab.
- Bí mật webhook: tạo chuỗi ngẫu nhiên dài **riêng cho island**, đặt cùng giá trị ở cả hai phía.
- Với cách runner tự lưu trữ: token **plugin** (có quyền `liveActivity.write` và không gì khác) đặt trong biến bí mật của CI.

## Gỡ

Tắt `ci` (activity của connector bị gỡ), xóa bí mật webhook đã lưu, xóa webhook ở GitHub/GitLab.

## Giới hạn

- Chỉ hiển thị trạng thái; không kích hoạt/hủy pipeline.
- Webhook cục bộ chỉ hoạt động nếu *bạn* đưa được yêu cầu tới `127.0.0.1` (xem trên).
- Chịu giới hạn chung: ≤ 5 activity/nguồn, ≤ 2 cập nhật/giây.
