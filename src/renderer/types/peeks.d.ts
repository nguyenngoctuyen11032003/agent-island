// Kiểu IPC renderer cho "peeks" — thuộc Agent F (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    peeks: { methods: {}; events: {} };
  }
}
