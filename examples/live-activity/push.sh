#!/usr/bin/env bash
# Đẩy một activity "progress" lên Agent Island bằng curl.
# Cần: biến môi trường ISLAND_TOKEN (token plugin có quyền liveActivity.write).
# Tùy chọn: ISLAND_PORT (mặc định 47841). Host cố định 127.0.0.1.
set -euo pipefail

: "${ISLAND_TOKEN:?Hãy đặt ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)}"
PORT="${ISLAND_PORT:-47841}"

BODY='{"id":"example-sh","kind":"progress","title":"Ví dụ push.sh","subtitle":"từ bash","progress":0.4,"expiresIn":120}'

# -sS: im lặng nhưng vẫn báo lỗi; -w in mã HTTP; --fail-with-body để lỗi 4xx/5xx trả mã thoát khác 0.
curl -sS --fail-with-body -X POST "http://127.0.0.1:${PORT}/v1/activities" \
  -H "Authorization: Bearer ${ISLAND_TOKEN}" \
  -H "Content-Type: application/json; charset=utf-8" \
  -d "${BODY}" \
  -w '\nHTTP %{http_code}\n'
