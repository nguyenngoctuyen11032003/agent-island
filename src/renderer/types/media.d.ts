// Kiểu IPC renderer cho "media" — thuộc Agent F (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    media: { methods: {}; events: {} };
  }
}
