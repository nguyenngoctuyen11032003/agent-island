// Ví dụ WebSocket (Node >= 22, `WebSocket` toàn cục): gửi activity có nút bấm và lắng nghe `action`.
// Cần: ISLAND_TOKEN (token plugin có quyền liveActivity.write VÀ actions.callback để nhận nút bấm).
// Tùy chọn: ISLAND_PORT (mặc định 47841), ISLAND_LISTEN_SEC (mặc định 60: thời gian lắng nghe). Host cố định 127.0.0.1.
const token = process.env.ISLAND_TOKEN;
if (!token) {
  console.error("Hãy đặt ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)");
  process.exit(1);
}
const port = process.env.ISLAND_PORT ?? "47841";
const listenSec = Number(process.env.ISLAND_LISTEN_SEC ?? "60");

const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/ws`);
let timer;

const done = (code) => {
  clearTimeout(timer);
  try { ws.close(); } catch { /* đã đóng */ }
  process.exitCode = code;
};

ws.addEventListener("open", () => {
  // Thông điệp được xử lý tuần tự: auth trước, rồi push.
  ws.send(JSON.stringify({ type: "auth", token }));
  ws.send(JSON.stringify({
    type: "push",
    ref: "r1",
    activity: {
      id: "example-ws",
      kind: "alert",
      title: "Ví dụ ws-client",
      subtitle: "bấm một nút trên island",
      actions: [{ id: "ok", label: "Đồng ý" }, { id: "later", label: "Để sau" }],
      expiresIn: Math.max(30, listenSec),
    },
  }));
  timer = setTimeout(() => done(0), listenSec * 1000);
});

ws.addEventListener("message", (ev) => {
  let msg;
  try { msg = JSON.parse(String(ev.data)); } catch { return; }
  switch (msg.type) {
    case "ready": console.log("sẵn sàng, API v" + msg.v); break;
    case "ack": console.log("đã nhận", msg.id, msg.ref ?? ""); break;
    case "action": console.log(`người dùng bấm "${msg.actionId}" trên "${msg.activityId}"`); break;
    case "revoked": console.error("token đã bị thu hồi"); done(1); break;
    case "error": console.error("lỗi:", msg.error?.code, msg.error?.field ?? "", msg.error?.message ?? ""); break;
    default: break;
  }
});

ws.addEventListener("error", () => { console.error("Không kết nối được tới island (đã bật cổng Live Activity chưa?)"); done(1); });
ws.addEventListener("close", () => { clearTimeout(timer); });
