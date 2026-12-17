# Báo cáo M10: Bảo mật, riêng tư, cập nhật, ký số

Ngày: 2026-12-18. Nhánh tích hợp: `feat/sec-wire` (gộp `feat/sec-{update,supply,electron,redact,privacy,pair}`).
Chi tiết từng vùng: `NOTES/sec-update.md`, `sec-supply.md`, `sec-electron.md`, `sec-redact.md`, `redact-eval.md`, `sec-privacy.md`, `sec-pair.md`.

## Đã làm
- **Cập nhật v2 có chữ ký:** manifest ký thêm `seq`, `expiresAt`, `releasedAt`, `notes`; khóa chính + khóa phụ; chống phát lại, hết hạn, hạ cấp lược đồ; biến môi trường ghi đè chỉ có tác dụng ở bản chưa đóng gói; nguồn tải chỉ HTTPS từ máy chủ GitHub; quay về bản trước sau 2 lần crash (luôn hỏi người dùng); hoãn cập nhật.
- **Chuỗi cung ứng:** Electron Fuses (RunAsNode, NODE_OPTIONS, `--inspect` tắt; chỉ nạp từ asar + kiểm toàn vẹn asar + mã hóa cookie bật), CI có audit/giấy phép/SBOM CycloneDX, Dependabot, bước ký SignPath có điều kiện (mặc định bỏ qua và ghi "CHƯA ký"), `CODE_SIGNING_POLICY.md`, `SECURITY.md`, `docs/signpath-application.md`.
- **Cứng hóa Electron:** `webPreferences` dùng chung, CSP chặt cho bản đóng gói, kiểm nguồn gọi IPC (`senderFrame`), quyền trình duyệt mặc định từ chối, chặn điều hướng và `window.open`, kiểm Origin/Host/Sec-Fetch ở máy chủ hook, `openExternalSafe`.
- **Che dữ liệu nhạy cảm:** `redact()` mở rộng (khóa API nhiều nhà cung cấp, JWT, chuỗi kết nối DB, khóa riêng, thẻ qua Luhn, IBAN, mật khẩu, OTP); OTP chỉ trong RAM, tự xóa, che khi chia sẻ màn hình, không vào AI/điện thoại/nhật ký.
- **Trung tâm riêng tư:** trang "Island đang kết nối tới đâu" (23 dòng, miền lấy từ mã thật, test quét mã đỏ nếu có kết nối mới chưa khai báo), kiểm kê dữ liệu, **Xuất dữ liệu** (không gồm bí mật), **Xóa toàn bộ dữ liệu** (xem trước, gõ XÓA, chỉ trong thư mục dữ liệu), `docs/privacy.md`.
- **Ghép đôi điện thoại:** kiểm từng gạch 14.3 bằng test tấn công thật (nguồn lạ cắt trước TLS, nhật ký đủ, đồng hồ chỉnh lùi, cảnh báo mạng Public), sửa chuỗi giao diện nói quá, `docs/pairing-threat-model.md`.
- **Nối tích hợp:** bản vá `index.ts`, trình gỡ NSIS không còn dựa vào RunAsNode (`src/main/cleanup-cli.ts`), shim `island.cmd` dùng Node hệ thống, chuỗi lỗi cập nhật vào giao diện, `PrivacyCenter` vào Cài đặt › Riêng tư & dữ liệu.

## Số đo (trước → sau)
| Hạng mục | Trước | Sau |
|---|---|---|
| Vitest toàn bộ | 8030 đạt / 11 bỏ qua (M9) | **8797 đạt / 12 bỏ qua / 0 lỗi** (lần chạy cuối; một test 413 từng đỏ ngẫu nhiên khi máy tải nặng, đã làm chịu được ECONNRESET, chạy riêng 3/3 đạt) |
| E2E cô lập (`e2e-m10.mjs`, Electron thật, CDP) | n/a | **27/27** |
| `npm audit --omit dev` mức ≥ high | n/a | 0 |
| Corpus che dữ liệu (nhóm chuẩn) | n/a | 617 mẫu dương: phát hiện 100%; 353 mẫu âm: 1 dương tính giả. **Nhóm khó: 14/53.** Corpus do cùng tác giả viết nên 100% là cận trên |
| Ảnh hồi quy | 124 | 124 (cập nhật 4 ảnh trang Riêng tư) |

## Bảng kiểm chứng
| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Chữ ký v2, seq, hết hạn, hạ cấp, khóa phụ | ✅ | 152 test mới `tests/release`, dùng khóa Ed25519 sinh tạm; chạy thật `gen-update-key` → `make-update-manifest` → `release-check`: "chữ ký phù hợp" |
| `UPDATE_PUBLIC_KEY` vẫn rỗng | ✅ | test khóa điều này; AI không tạo khóa thay người dùng |
| Cài đè / hạ cấp bằng trình cài NSIS thật, rollback sau 2 crash | ⚠️ | chỉ logic thuần + typecheck; chưa chạy trình cài thật |
| Fuses có hiệu lực | ✅ | agent sec-supply: `electron-builder --dir`, đọc fuse, 10/10 thử cô lập có đối chứng (RunAsNode, NODE_OPTIONS, `--inspect`, toàn vẹn asar, onlyLoadAppFromAsar) |
| Trình gỡ NSIS với fuse mới | ⚠️ | đã sửa (cờ `--agent-island-cleanup-hooks`); chưa chạy trình gỡ thật |
| CLI `island` bản cài | ⚠️ | `node island.js version` chạy được; shim `.cmd` và PATH chưa thử, cần Node ≥ 18 |
| CSP chặt, IPC kiểm nguồn, quyền trình duyệt, chặn điều hướng | ✅ | E2E: script nội tuyến không chạy, `state:get` từ trang `data:` bị từ chối ở main, camera/định vị bị từ chối, `window.open` bị chặn; `tests/security` 74 test |
| Hook server chặn Origin ngoài/rỗng, Sec-Fetch, Host lạ, thiếu token | ✅ | E2E 6 ca + `tests/hardening` |
| Trang Riêng tư trong Cài đặt, xuất, xem trước xóa, xóa cần `confirm:true` | ✅ | E2E: 23 kết nối, bản xuất có `manifest.json` và không có token/khóa, `wipe` thiếu confirm → `confirm-required`, hộp thoại 2 bước (ảnh `m10-*`) |
| Xóa thật (confirm) trong app đang chạy | ⚠️ | không chạy trong E2E vì app tự khởi động lại; đã kiểm bằng test thư mục tạm (`..`, junction, đường dẫn tuyệt đối) |
| Che dữ liệu + OTP | ✅/⚠️ | 220 + 22 + 17 test; chưa xem OTP bằng mắt trong app thật; Win+V vẫn có thể giữ mã |
| Ghép đôi 14.3 | ⚠️ | test tấn công bằng máy khách giả (377 test); **chưa thử điện thoại và Wi-Fi thật** |
| Ký mã SignPath | ❌ | chưa có tài khoản, chưa nộp đơn (việc của chủ dự án); bước CI có điều kiện chưa chạy trên runner |

## Giới hạn nền tảng
- Fuse `grantFileProtocolExtraPrivileges` phải để **bật** vì renderer nạp bằng `file://`; muốn tắt cần chuyển sang giao thức `app://`.
- Fuse không chặn `--remote-debugging-port` của Chromium.
- Trình duyệt di động không ghim được chứng chỉ tự ký: "ghim" là người dùng so dấu vân tay bằng mắt.
- `style-src 'unsafe-inline'` vẫn còn (chưa duyệt hết các tab).
- Electron không đặt được cờ loại trừ clipboard cùng văn bản nên Win+V có thể thấy mã OTP.
- `userData` của Chromium nằm ngoài thư mục dữ liệu nên nút Xóa không chạm tới.

## Rủi ro và việc còn tồn
- **Electron 38.8.6 lỗi thời:** 32 khuyến cáo (9 mức cao), đi kèm bản phát hành. CI chỉ báo cáo, chưa chặn. Cần một gói nâng riêng (đề xuất 45.x) rồi chạy lại fuse, E2E, ảnh hồi quy.
- `PhoneLink` cũ (HTTP) chưa xóa: mã chết, đã khóa bằng test và chỉ nghe địa chỉ được truyền vào; xóa cần sửa 5 file test.
- Phải làm mới manifest trước 90 ngày (workflow `refresh-manifest.yml`, chưa chạy thật), nếu không mọi app báo `expired`.
- Module Thông báo còn giữ chữ gốc có OTP trong `title/body` đến hết TTL của nó; cần chuyển sang `detectOtp/maskOtps`.
- Chưa mã hóa `conversations.json`, `assistant-history.json`, `sessions.json`, `phone-tls-key.pem`; token hook là văn bản thường (ACL: chỉ SYSTEM, Administrators, người dùng).
- Quy trình: agent sec-supply từng chạy nhầm bản đóng gói trên dữ liệu thật ~3 phút (ghi lại vài script `.ps1`, `sessions.json`, `spool.ndjson`, `game.json`, `calendar-extras.json` trong `~/.agent-island`; `config.json`, token, `~/.claude`, `~/.codex` không đổi).
- Ảnh hồi quy `vi/settings-18` (Phím tắt) lệch trên máy này do phím tắt toàn cục bị app khác giữ; không liên quan thay đổi; ảnh chuẩn không cập nhật.
- Commit hợp đồng M10 lỡ đưa `Microsoft/` và hai file đặc tả vào lịch sử `main`; đã gỡ khỏi git ở nhánh này (file giữ trên máy).

## Việc cần bạn làm
1. Chọn nhà cung cấp ký mã. Miễn phí: SignPath Foundation (chủ dự án tự nộp đơn, xem `docs/signpath-application.md`); điền `<tên>`/email trong `CODE_SIGNING_POLICY.md` và `SECURITY.md`.
2. Tự tạo và cất khóa Ed25519 (`node scripts/gen-update-key.mjs`, theo `docs/releases/SIGNING.md`), đặt secret `UPDATE_SIGNING_KEY`, rồi dán khóa công khai qua PR. AI không tạo khóa thay bạn.
3. Bật *Private vulnerability reporting* và *Dependabot security updates* trên GitHub; tạo nhãn `dependencies`, `github-actions`; bảo vệ nhánh `main`.
4. Thử ghép đôi với điện thoại và Wi-Fi thật (12 bước trong `NOTES/sec-pair.md`).
5. Thử cài bản build trên máy sạch: trình cài, trình gỡ (hỏi gỡ hook), shim `island.cmd`, cập nhật đè.
6. Đọc `docs/privacy.md` (điền ngày hiệu lực, cân nhắc ý kiến pháp lý trước khi phát hành thương mại) và thử tay Xuất/Xóa dữ liệu trong thư mục tạm.
7. Quyết định gói nâng Electron (xem Rủi ro).

## Gói tiếp theo
Nâng Electron + bỏ `unsafe-inline` + chuyển `app://` (nếu muốn tắt `grantFileProtocolExtraPrivileges`); hoặc hoàn thiện phát hành (thử trình cài thật, SignPath, manifest tự làm mới).
