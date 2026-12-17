#!/usr/bin/env python3
"""Đẩy một activity "progress" lên Agent Island, chỉ dùng thư viện chuẩn.

Cần: biến môi trường ISLAND_TOKEN (token plugin có quyền liveActivity.write).
Tùy chọn: ISLAND_PORT (mặc định 47841). Host cố định 127.0.0.1.
"""
import json
import os
import sys
import urllib.error
import urllib.request

HOST = "127.0.0.1"


def main() -> int:
    token = os.environ.get("ISLAND_TOKEN")
    if not token:
        print("Hãy đặt ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)", file=sys.stderr)
        return 1
    port = os.environ.get("ISLAND_PORT", "47841")
    activity = {
        "id": "example-py",
        "kind": "progress",
        "title": "Ví dụ push.py",
        "subtitle": "từ Python",
        "progress": 0.4,
        "expiresIn": 120,
    }
    req = urllib.request.Request(
        f"http://{HOST}:{port}/v1/activities",
        data=json.dumps(activity, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            print("HTTP", r.status)
            body = r.read().decode("utf-8", "replace")
            if body:
                print(body)
        return 0
    except urllib.error.HTTPError as e:
        print("Máy chủ trả HTTP", e.code, e.read().decode("utf-8", "replace"), file=sys.stderr)
        return 1
    except urllib.error.URLError:
        print("Không kết nối được tới island (đã bật cổng Live Activity chưa?)", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
