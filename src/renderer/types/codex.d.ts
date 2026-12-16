// Kiểu IPC renderer cho "codex" — thuộc Agent C (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    codex: { methods: {}; events: {} };
  }
}
