import { clipboard } from "electron";
import { redact } from "../../core/redact";
import { isPrivateClip } from "../../core/clip-private";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { ecoMs } from "../power";

export interface ClipEntry { id: number; text: string; ts: number }
const TTL = 24 * 3600_000;

/** Chữ island tự chép mà không được vào lịch sử (vd mã OTP từ nút "Chép mã" của Thông báo). */
const transient = new Set<string>();
export function skipClipHistory(text: string): void {
  if (transient.size > 20) transient.clear();
  transient.add(text);
}

/**
 * Lịch sử clipboard: tắt mặc định, chỉ trong bộ nhớ (không ghi đĩa), tối đa 30 mục, tự xóa sau 24 giờ.
 * Bỏ qua nội dung trông giống bí mật (khớp mẫu che dữ liệu) và bản copy mà ứng dụng nguồn đánh dấu riêng tư
 * (trình quản lý mật khẩu: xem core/clip-private.ts; đã kiểm bằng Electron 38 trên Windows 11).
 */
export function createClipboard(host: ModuleHost) {
  let timer: NodeJS.Timeout | undefined;
  let items: ClipEntry[] = [];
  let seq = 0;
  let lastText = "";
  let ctx: ModuleContext | undefined;
  const publish = () => ctx?.setData({ items });
  const mod: MainModule & { clear(): void; copy(id: number): void } = {
    id: "clipboard",
    requiredPermissions: ["Đọc nội dung clipboard (chỉ trong bộ nhớ)"],
    start(c) {
      ctx = c;
      lastText = clipboard.readText();
      let tickAt = 0;
      timer = setInterval(host.guard("clipboard", () => {
        const now = Date.now();
        // Tiết kiệm pin: 4,5 s/lần thay vì 1,5 s.
        if (now - tickAt < ecoMs(1500) - 200) return;
        tickAt = now;
        const before = items.length;
        items = items.filter((i) => now - i.ts < TTL);
        const t = clipboard.readText();
        if (t && t !== lastText) {
          lastText = t;
          if (transient.delete(t)) return;
          if (redact(t) === t && t.length <= 4000 && !isPrivateClip(clipboard)) {
            items = [{ id: ++seq, text: t, ts: now }, ...items.filter((i) => i.text !== t)].slice(0, 30);
            return publish();
          }
        }
        if (items.length !== before) publish();
      }), 1500);
      publish();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; items = []; ctx = undefined; },
    clear() { items = []; publish(); },
    copy(id) { const i = items.find((x) => x.id === id); if (i) { lastText = i.text; clipboard.writeText(i.text); } },
  };
  return mod;
}
