// Kiểu IPC renderer cho "controls" — thuộc Agent E (xem OWNERSHIP.md). Khai báo method/sự kiện thật thay cho {} rỗng.
export {};
declare global {
  interface IslandApi {
    controls: { methods: {}; events: {} };
    mirror: { methods: {}; events: {} };
  }
}
