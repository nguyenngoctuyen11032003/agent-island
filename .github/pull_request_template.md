<!--
  Mẫu PR của Agent Island. Xóa dòng không áp dụng, nhưng đừng bỏ qua phần "Kiểm thử".
  Quy tắc đầy đủ: CONTRIBUTING.md.
-->

## Thay đổi gì và vì sao

<!-- 1–3 câu. Nêu issue/NOTES liên quan nếu có. -->

## Kiểm thử

- [ ] Sửa lỗi? Đã thêm test **tái hiện lỗi trước** (thấy test ĐỎ khi chưa sửa, XANH sau khi sửa) và ghi tên test ở đây: `...`
- [ ] PR sửa `src/core/**`? Đã thêm/sửa test dưới `tests/` cho phần thay đổi (CI đỏ nếu PR sửa core mà không đụng `tests/`).
- [ ] Module lõi mới thì có test nhập nó (cổng `gate:core`); không thêm module chưa test vào `scripts/core-test-baseline.json` (bảng chỉ được giảm).
- [ ] Không gõ chuỗi giống khóa/token thật vào mã nguồn hay test (sinh lúc chạy, hoặc thêm vào `scripts/secret-scan-allowlist.json` kèm lý do).
- [ ] Đã chạy `npm run qa` (typecheck + test:win + gate:core + scan:secrets) và dán kết quả/tóm tắt:

```
(dán đầu ra tóm tắt)
```

<!--
  Hiếm khi cần: PR chỉ sửa chú thích/đổi tên không đổi hành vi trong src/core nên không có test mới để thêm.
  Khi đó thêm MỘT dòng dưới đây (bỏ dấu comment, giữ đúng cú pháp, lý do ≥ 10 ký tự); cổng sẽ in lý do ra log.
  Miễn test core: <lý do>
-->

## Tác động tới người dùng / dữ liệu

- [ ] Không đổi định dạng dữ liệu đã lưu (hoặc có migration + test).
- [ ] Không thêm kết nối mạng/telemetry; không thêm phụ thuộc npm (hoặc đã nêu giấy phép + lý do).
- [ ] Giao diện thay đổi: đã cập nhật ảnh chuẩn (`npm run visual:update`) và xem lại bằng mắt.

## Việc cần người thử trên máy thật

<!-- Nếu thay đổi cần thiết bị/tài khoản thật mà bạn không thử được: ghi bước thử (xem docs/qa-manual.md) và để ⚠️ trong docs/qa-matrix.md. -->
