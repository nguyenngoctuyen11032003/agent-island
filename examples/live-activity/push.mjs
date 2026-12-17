// Đẩy một activity "progress" lên Agent Island bằng fetch (Node >= 22).
// Cần: biến môi trường ISLAND_TOKEN (token plugin có quyền liveActivity.write).
// Tùy chọn: ISLAND_PORT (mặc định 47841). Host cố định 127.0.0.1.
const token = process.env.ISLAND_TOKEN;
if (!token) {
  console.error("Hãy đặt ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)");
  process.exit(1);
}
const port = process.env.ISLAND_PORT ?? "47841";

const activity = {
  id: "example-mjs",
  kind: "progress",
  title: "Ví dụ push.mjs",
  subtitle: "từ Node.js",
  progress: 0.4,
  expiresIn: 120,
};

try {
  const res = await fetch(`http://127.0.0.1:${port}/v1/activities`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(activity),
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  console.log("HTTP", res.status, text);
  if (res.status === 429) {
    console.error(`Gửi quá nhanh; thử lại sau ${res.headers.get("retry-after") ?? "vài"} giây`);
  }
  process.exit(res.ok ? 0 : 1);
} catch {
  console.error("Không kết nối được tới island (đã bật cổng Live Activity chưa?)");
  process.exit(1);
}
