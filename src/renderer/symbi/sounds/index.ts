// Nạp mẫu thu của mèo và chó. Tệp WAV nằm sẵn trong mã đã đóng gói (dạng base64, mỗi con một gói riêng, chỉ nạp khi bật tiếng), nên chạy được
// dưới file:// và CSP chặt mà không cần fetch. Nguồn và giấy phép: THIRD_PARTY_NOTICES.md.
import { readTake, type Take, type TakeBank } from "../../../core/symbi/takes";
import type { SymbiKind } from "../../../core/symbi/types";

const PACK: Record<SymbiKind, (() => Promise<{ default: Record<string, string> }>) | null> = { cat: () => import("./cat"), dog: () => import("./dog"), venom: null };

export async function loadTakes(kind: SymbiKind): Promise<TakeBank | undefined> {
  const pack = PACK[kind]; if (!pack) return undefined;
  const out = new Map<string, Take>();
  for (const [path, url] of Object.entries((await pack()).default)) {
    const text = atob(url.slice(url.indexOf(",") + 1)), b = new Uint8Array(text.length); for (let i = 0; i < b.length; i++) b[i] = text.charCodeAt(i);
    const t = readTake(b); if (t) out.set(path.slice(path.lastIndexOf("/") + 1, -4), t);
  }
  return out;
}
