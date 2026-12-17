# Đo bộ lọc bí mật (`redact`) — M10, vùng sec-redact (Prompt 14.7)

Số liệu dưới đây là **số đo thật** từ `REDACT_EVAL_PRINT=1 npx vitest run tests/redact` (lần chạy cuối của gói này). Test thất bại nếu nhóm "định dạng cố định" dưới `REDACT_TARGET_DETECTION` = 0,99.

## Phương pháp
- Bộ dữ liệu: `tests/redact/corpus/positive.json` (617 mẫu) và `negative.json` (353 mẫu), sinh bằng `tests/redact/corpus/generate.ts` (PRNG mulberry32, hạt `CORPUS_SEED = 20261218`; test kiểm "sinh lại = đúng bằng JSON đã lưu"). Ghi lại: `REDACT_CORPUS_WRITE=1 npx vitest run tests/redact/corpus.test.ts`.
- Trong JSON và bảng nhà cung cấp, chuỗi khóa giả được chèn ký tự `¦` (mỗi 5 ký tự) để bộ quét bí mật của GitHub (push protection) không chặn nhầm; test bỏ `¦` khi nạp. Muốn xem khóa nguyên vẹn: đọc kết quả của `generate()`.
- **Toàn bộ là dữ liệu giả** dựng bằng nối chuỗi/ngẫu nhiên có hạt, không có khóa/token/số thẻ/số tài khoản thật. Thẻ giả dùng đầu số mạng thẻ + chữ số kiểm Luhn tính ra; IBAN giả tính mod-97.
- Mỗi mẫu dương có `secret` (đoạn phải biến mất sau `redact`) và nhãn `kind`; mẫu được tính là "phát hiện" khi `secret` KHÔNG còn trong đầu ra. Mỗi mẫu âm là câu "trông giống" bí mật (số điện thoại, mã đơn hàng, tiền, ngày, UUID/hash, số seri, số dài thường, văn xuôi, số gần từ khóa, IBAN/thẻ sai kiểm tra) mà **đầu ra phải đúng bằng đầu vào**.
- Hai tầng mẫu dương: **standard** (biến thể thường gặp: nhiều tiền tố/độ dài/ngôn ngữ/dấu phân cách) và **hard** (cố tình khó: khóa bị chẻ, thẻ nhóm 2 số, mã chữ-số, tiếng Pháp…). Hard KHÔNG có mục tiêu; ghi ra để biết giới hạn.
- Mục tiêu: định dạng cố định (khóa API, JWT, URL DB, khóa riêng, thẻ, token, IBAN, email, điện thoại) ≥ 0,99; **phụ thuộc ngữ cảnh** (OTP, mật khẩu, STK VN) mục tiêu riêng ≥ 0,95 vì không thể đoán khi thiếu ngữ cảnh; dương tính giả toàn bộ ≤ 2 %; các loại "không mơ hồ" (số điện thoại, mã đơn, tiền, ngày, UUID/hash, seri, văn xuôi, số gần từ khóa, IBAN/thẻ sai kiểm tra) phải 0 dương tính giả.

## Tầng standard (564 mẫu) — kết quả
| Nhóm | Mẫu | Phát hiện | Tỉ lệ | Mục tiêu |
|---|---:|---:|---:|---:|
| api-key (mọi nhà cung cấp trong bảng test + luật cũ) | 126 | 126 | 100,0 % | 0,99 |
| jwt | 30 | 30 | 100,0 % | 0,99 |
| db-url (user:pass@) | 44 | 44 | 100,0 % | 0,99 |
| private-key (PEM/OpenSSH/PuTTY) | 32 | 32 | 100,0 % | 0,99 |
| card (Luhn + mạng thẻ) | 50 | 50 | 100,0 % | 0,99 |
| token (Bearer/`token=`/…) | 32 | 32 | 100,0 % | 0,99 |
| bank-account: IBAN | 28 | 28 | 100,0 % | 0,99 |
| email (chỉ khi `pii: true`) | 24 | 24 | 100,0 % | 0,99 |
| phone (chỉ khi `pii: true`) | 28 | 28 | 100,0 % | 0,99 |
| otp (cần ngữ cảnh vi+en) | 80 | 80 | 100,0 % | 0,95 |
| password (`password=`, `mật khẩu:`, PIN…) | 60 | 60 | 100,0 % | 0,95 |
| bank-account: STK VN (cần "STK/số tài khoản/account") | 30 | 30 | 100,0 % | 0,95 |

## Tầng hard (53 mẫu) — chỗ CHƯA đạt (không có mục tiêu, ghi trung thực)
Tổng: phát hiện 14/53 (26,4 %).
| Biến thể | Mẫu | Phát hiện | Vì sao |
|---|---:|---:|---|
| api-key: hex 40 ký tự trần, không tiền tố | 6 | 0 | Không phân biệt được với hash git/SHA-1 → cố ý KHÔNG che (tránh dương tính giả lớn). |
| api-key: khóa bị cắt bằng dấu cách | 6 | 0 | Mẫu khóa cần liền mạch; ghép lại sẽ làm tăng dương tính giả. |
| bank-account: số tài khoản không có nhãn | 4 | 0 | Số 8–16 chữ số trần quá giống mã đơn/số điện thoại; luật là PHẢI có ngữ cảnh. |
| card: nhóm 2 số ("41 11 11 …") | 4 | 0 | Cách viết hiếm; chưa hỗ trợ. |
| db-url: mật khẩu chứa `@` chưa mã hóa | 1 | 0 | Không xác định được ranh giới user:pass khi `@` không được `%40`. |
| otp: mã cách từng chữ số ("4 8 2 9 1 3") | 4 | 0 | Chưa hỗ trợ ghép chữ số rời. |
| otp: mã chữ-số ("A7K9P2") | 4 | 0 | Chỉ che mã 4–8 CHỮ SỐ (đúng yêu cầu); mã chữ-số quá dễ nhầm từ thường. |
| otp: ngôn ngữ khác (Pháp) | 4 | 0 | Chỉ có từ khóa vi + en. |
| password: mô tả bằng câu dài ("pass vào máy là X") | 6 | 0 | Chỉ nhận cụm từ khóa gần dấu `:`/`=`/"là". |
| card: ngăn bằng dấu chấm | 6 | 6 | Đạt. |
| otp: số xa từ khóa | 4 | 4 | Đạt. |
| password: xuống dòng giữa nhãn và giá trị | 4 | 4 | Đạt. |

## Dương tính giả (353 mẫu âm)
| Loại | Mẫu | Dương tính giả |
|---|---:|---:|
| số điện thoại | 40 | 0 |
| mã đơn hàng | 45 | 0 |
| tiền | 40 | 0 |
| ngày/giờ | 40 | 0 |
| UUID/hash | 30 | 0 |
| số seri | 36 | 0 |
| số dài thường | 40 | **1** |
| văn xuôi | 38 | 0 |
| số gần từ khóa | 16 | 0 |
| IBAN trông giống nhưng sai mod-97 | 14 | 0 |
| số 13–19 chữ số sai Luhn | 14 | 0 |
| **Tổng** | **353** | **1 (0,28 %)** |

Dương tính giả duy nhất: `FYI Mã 3570579440353248 — thanks`: số 16 chữ số ngẫu nhiên **vừa đúng Luhn vừa có đầu số JCB** → không thể phân biệt với thẻ thật. Đây là giới hạn nội tại của kiểm Luhn + đầu số (xác suất ≈ vài phần nghìn với số 16 chữ số ngẫu nhiên). Ưu tiên chọn che nhầm hơn là lọt thẻ.

## Giới hạn của phép đo (đọc kỹ)
1. **Bộ mẫu do chính tác giả bộ lọc viết** (cùng người viết bộ sinh và bộ phát hiện) nên tầng standard 100 % là **cận trên**, không phải tỉ lệ ngoài thực tế. Có thêm bộ độc lập cũ `tests/hardening/redact-corpus.test.ts` (152 ca) + `redact-variants.test.ts` vẫn xanh nhưng cũng cùng nhóm tác giả. Muốn số tin cậy hơn cần mẫu thật đã ẩn danh từ người dùng thật (chưa có, và gói này không quét đĩa/không thu dữ liệu).
2. Khóa nhà cung cấp dựa vào **định dạng công khai đã biết lúc viết**; nhà cung cấp đổi định dạng thì rơi về luật chung (`key=`, `Bearer`…) — mức che thấp hơn.
3. Email/số điện thoại chỉ che khi `redact(text, { pii: true })` (log và nhật ký dùng `pii: true`; mặc định tắt vì test an toàn cũ yêu cầu giữ nguyên email/số điện thoại trong tiêu đề UI).
4. OTP/STK/mật khẩu phụ thuộc ngữ cảnh → mục tiêu riêng 0,95; mẫu thiếu ngữ cảnh KHÔNG bị che (cố ý).
5. Hiệu năng: `tests/redact/redact-m10.test.ts` chạy 25 chuỗi đối kháng × 1 MB cho mọi luật mới; chậm nhất ≈ 0,4–0,7 s/MB trên máy phát triển (ngưỡng test 2 s). Không có ReDoS quan sát được.
