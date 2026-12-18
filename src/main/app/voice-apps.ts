/**
 * Danh sách ứng dụng cho giọng nói (gợi ý nhận dạng + sửa tên khi nghe sai + lệnh "mở <app>").
 * Chỉ ghép hai nguồn ĐÃ CÓ, không quét thêm gì: bảng dựng sẵn của Windows (cu/apps.ts: Notepad, Paint, Calculator…) và chỉ mục lối tắt
 * Start Menu của launcher (launcherIndex.apps). Không đọc đĩa, không gọi mạng.
 */
import { isUsefulAppName, popularityWeight, type AppCandidate } from "../../core/app-match";
import { BUILTIN_APPS } from "../cu/apps";
import { launcherIndex } from "./context";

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
  for (const b of BUILTIN_APPS) add(b.label, "builtin", 3);
  for (const e of src) add(e.name, "index", popularityWeight(e.name));
  cache = { src, len: src.length, list };
  return list;
}
