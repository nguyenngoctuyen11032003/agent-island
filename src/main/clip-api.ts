import { clipboard } from "electron";

/**
 * Clipboard hệ thống của Electron. Từ Electron 45 các hàm clipboard của tiến trình chính trả Promise (không còn đồng bộ),
 * nên mọi nơi chạm clipboard đi qua lớp mỏng này: ghi thì "bắn rồi quên" (lỗi bị nuốt), đọc thì luôn là Promise.
 */
export const sysClip = {
  writeText(text: string): void { void Promise.resolve(clipboard.writeText(text)).catch(() => { /* clipboard bận */ }); },
  readText(): Promise<string> { return Promise.resolve(clipboard.readText()); },
  clear(): void { try { clipboard.clear(); } catch { /* bỏ qua */ } },
};
