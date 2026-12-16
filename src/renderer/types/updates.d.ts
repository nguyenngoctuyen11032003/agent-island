// Kiểu IPC renderer cho "updates" — thuộc Agent G (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    update: { methods: {}; events: {} };
    platform: { methods: {}; events: {} };
  }
}
