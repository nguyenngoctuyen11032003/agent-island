/**
 * Danh sách ứng dụng cho giọng nói (gợi ý nhận dạng + sửa tên khi nghe sai + lệnh "mở <app>").
 * Chỉ ghép hai nguồn ĐÃ CÓ, không quét thêm gì: bảng dựng sẵn của Windows (cu/apps.ts: Notepad, Paint, Calculator…) và chỉ mục lối tắt
 * Start Menu của launcher (launcherIndex.apps). Không gọi mạng; danh sách không đọc đĩa. Gợi ý theo mức dùng (`usedAppVocab`) chỉ ĐỌC
 * lịch sử mở của Launcher (launcher-usage.json) khi người dùng còn bật lịch sử đó; không ghi gì.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isShellLikeApp, isUsefulAppName, popularityWeight, type AppCandidate } from "../../core/app-match";
import { Frecency } from "../../core/lnc-frecency";
import type { VocabItem } from "../../core/stt-vocab";
import { BUILTIN_APPS } from "../cu/apps";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import lncFragment from "../settings-fragments/lnc";
import { ctx, launcherIndex } from "./context";

export interface VoiceApp extends AppCandidate { weight: number }

let cache: { src: unknown; len: number; list: VoiceApp[] } | null = null;

/** Mảng trả về giữ nguyên tham chiếu khi chỉ mục không đổi (core/app-match.ts nhớ chỉ mục theo tham chiếu mảng). */
export function voiceApps(): VoiceApp[] {
  const src = launcherIndex.apps;
  if (cache && cache.src === src && cache.len === src.length) return cache.list;
  const seen = new Set<string>();
  const list: VoiceApp[] = [];
  const add = (label: string, source: "builtin" | "index", weight: number) => {
    const k = label.toLowerCase();
    if (seen.has(k) || !isUsefulAppName(label)) return;
    seen.add(k);
    list.push({ label, source, weight });
  };
  // Mục mở bằng đối số (Cài đặt, thư mục…) không cần chiếm chỗ trong gợi ý nhận dạng.
  for (const b of BUILTIN_APPS) add(b.label, "builtin", b.args ? 1 : 3);
  for (const e of src) add(e.name, "index", popularityWeight(e.name));
  cache = { src, len: src.length, list };
  return list;
}

/** Số ứng dụng hay dùng đưa vào gợi ý: đoạn prompt ngắn, thêm nhiều tên làm tiếng Việt tệ đi (NOTES/i-stt.md). */
const MAX_USED = 4;
/** Đọc lại lịch sử sau ngần này. */
const USAGE_TTL_MS = 60_000;
let usage: Frecency | null = null;
let readAt = -Infinity;
/** Ứng dụng đã mở bằng giọng trong lần chạy này (nhãn → số lần), chỉ giữ trong RAM. */
const openedByVoice = new Map<string, number>();

export function noteAppOpened(label: string): void {
  openedByVoice.set(label, (openedByVoice.get(label) ?? 0) + 1);
}

/** Đọc nền, chỉ đọc: `Frecency` ở đây không bao giờ `record` nên không có gì để ghi. */
function refreshUsage(): void {
  if (Date.now() - readAt < USAGE_TTL_MS) return;
  readAt = Date.now();
  const none = async () => {};
  const next = new Frecency({ path: join(DATA_DIR, "launcher-usage.json"), fs: { readFile: (p) => readFile(p, "utf8"), writeFile: none, rename: none, unlink: none }, now: () => Date.now() });
  void next.load().then(() => { usage = next; });
}

/** Tên ứng dụng từ đường dẫn lối tắt (khi chỉ mục launcher chưa dựng). Khóa lịch sử viết thường nên viết hoa lại chữ đầu. */
const nameFromPath = (p: string) => (p.split(/[\\/]/).pop() ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/(^|\s)(\p{Ll})/gu, (_, s: string, c: string) => s + c.toUpperCase());

/** Ứng dụng người dùng thật sự mở (Launcher + giọng nói), dùng nhiều đứng trước: tên riêng cho gợi ý nhận dạng (setVocabProvider). */
export function usedAppVocab(): VocabItem[] {
  const score = new Map<string, number>(openedByVoice);
  const add = (name: string, n: number) => { if (n > 0) score.set(name, (score.get(name) ?? 0) + n); };
  if (fragmentOf(ctx.settings, lncFragment).frecency) {
    refreshUsage();
    if (usage) {
      if (launcherIndex.apps.length) for (const e of launcherIndex.apps) add(e.name, usage.bonus(`app:${e.path.toLowerCase()}`));
      else for (const x of usage.top(MAX_USED * 2, "app:")) add(nameFromPath(x.key.slice(4)), x.bonus);
    }
  }
  return [...score].filter(([name]) => isUsefulAppName(name) && !isShellLikeApp(name))
    .sort((a, b) => b[1] - a[1]).slice(0, MAX_USED).map(([text]) => ({ text, weight: 3 }));
}
