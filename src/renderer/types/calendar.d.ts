// Kiểu IPC renderer cho "calendar" — thuộc Agent D (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    calendar: { methods: {}; events: {} };
  }
}
