# Fixture provider

| File | Nguồn |
|---|---|
| `claude-ok.ndjson`, `claude-multi-delta.ndjson`, `claude-bad-model.ndjson`, `claude-not-logged-in.ndjson` | Chạy thật `claude` 2.1.348 (2026-12-16), đã rút gọn dòng `init`/`result` và che tên người dùng/email. `not-logged-in` chạy với `CLAUDE_CONFIG_DIR` rỗng. |
| `codex-out-of-credits.jsonl`, `codex-not-logged-in.jsonl`, `codex-unsupported-model.jsonl` | Chạy thật `codex-cli` 0.166.0 (2026-12-16); `not-logged-in` với `CODEX_HOME` rỗng; đã che cf-ray/request id. |
| `*.synthetic.*` | TỔNG HỢP (chưa có bản chạy thật): `codex-success` theo mẫu ở learn.chatgpt.com/docs/non-interactive-mode (tài khoản Codex trên máy hết hạn mức); `claude-thinking` theo định dạng `thinking_delta` của Messages API stream; `claude-rate-limited` dựng theo trường `assistant.error`/`api_error_status` thấy ở lỗi thật — chuỗi thông báo là giả định. |
