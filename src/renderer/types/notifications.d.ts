// Kiểu IPC renderer cho "notifications" — thuộc Agent F (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    notif: { methods: {}; events: {} };
  }
}
