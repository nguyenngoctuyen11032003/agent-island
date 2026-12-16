// Kiểu IPC renderer cho "assistant" — thuộc Agent B (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    chat: { methods: {}; events: {} };
    providers: { methods: {}; events: {} };
  }
}
