# Bench kho hộp thư (M2-store)

Ngày đo: 2026-12-17. Máy dev Windows 11 x64 (ổ NVMe). Số dưới đây là **số chạy thật**, chép nguyên từ đầu ra test, không ước lượng.
Lệnh: `INBOX_BENCH=1 npx vitest run tests/inbox` (phần 10 000 item luôn chạy trong bộ test thường; phần 20 000 item và bench trong Electron chỉ chạy khi có `INBOX_BENCH=1`).

## 10 000 item trên đĩa (WAL, synchronous=FULL, mã hóa cột) — Node 24.19.0 / SQLite 3.53.3 (vitest)

Dữ liệu: 10 000 item, 8 người gửi, 8 loại, 2 nguồn, 3 % nhạy cảm; 30 % đã đọc, 10 % đã xử lý. Mỗi truy vấn trả trang 100 item **đã giải mã** + `counts()`.

| Phép đo | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) |
| --- | --- | --- | --- | --- |
| `query({filter:"all", limit:100})` | 15.36 | 16.21 | 16.70 | 17.93 |
| `query({filter:"urgent", limit:100})` | 13.63 | 16.44 | 17.24 | 24.64 |
| `query({filter:"people", limit:100, offset:5000})` | 12.45 | 13.69 | 14.18 | 14.50 |
| `counts()` | 5.73 | 6.12 | 6.32 | 6.35 |
| `query({text:"thao hop"})` (chỉ mục đã dựng) | 15.49 | 18.31 | 18.31 | 19.35 |
| `ingest()` một tin = emit→commit (fsync) | 0.78 | 0.95 | 12.26 | 12.67 |

- Nhập 10 000 item theo lô 100: 3 641 ms tổng (0.36 ms/item).
- Truy vấn tìm chữ lần đầu (dựng chỉ mục RAM 10 000 item, gồm giải mã): 521.67 ms.
- p99 của emit→commit ≈ 12 ms là lúc WAL tự checkpoint (`wal_autocheckpoint=1000`).
- Ngưỡng Prompt 6.9 (< 50 ms): **đạt**, test khẳng định p95 < 50 ms cho `all`, `urgent`, `counts`.

Trước tối ưu (cùng máy, cùng dữ liệu) `queryAll100` p50 31.31 / p95 43.51 / max 56.74 ms. Đã sửa: thêm `idx_items_rank(priority DESC, received_at DESC, id DESC)` (chỉ mục một phần `idx_items_open` không dùng được khi danh sách gồm cả `read`), `PRAGMA cache_size=-8192` (8 MiB), đệm tên cuộc trò chuyện đã giải mã.

## 10 000 item trong Node của Electron 38.8.6 (ELECTRON_RUN_AS_NODE, Node 22.22.0, SQLite 3.50.4)

`[electron bench] BENCH node=22.22.0 electron=38.8.6 items=10000 ingestMs=1391 queryAll100 p50=9.62 p95=10.60 max=11.93`

(Dữ liệu đơn giản hơn bench vitest: 40 cuộc trò chuyện, tất cả chưa đọc; số đo trong tiến trình riêng.)

## 20 000 item (INBOX_BENCH=1) — Node 24.19.0

| Phép đo | Kết quả |
| --- | --- |
| Nhập 20 000 item (lô 100) | 7 483 ms |
| Dựng chỉ mục tìm kiếm RAM (giải mã 20 000 payload) | 964.64 ms |
| Heap tăng sau khi dựng chỉ mục | 15.54 MB (không bật `--expose-gc`, số có nhiễu GC) |
| Quét chỉ mục ("hop du an") | p50 1.71 / p95 2.35 / max 2.62 ms |
| `purge()` khi không có gì hết hạn (chỉ xóa nội dung nhạy cảm quá 10 phút) | 12.45 ms |

⚠️ Dựng chỉ mục 20 000 item chặn luồng ~1 s: người tích hợp nên dựng trước lúc rảnh hoặc chuyển sang worker (xem NOTES/inbox-store.md, Giới hạn).

## Chưa đo

- HDD / laptop cũ (độ trễ fsync); Windows ARM64.
- Trong tiến trình main của Electron thật (đã đo trong Electron-as-node, cùng binary và cùng Node, nhưng không có cửa sổ/renderer chạy song song).
