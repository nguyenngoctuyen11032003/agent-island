/** Nhãn do tiến trình chính sinh ra theo ngôn ngữ giao diện (hàm thuần). Ngôn ngữ lạ rơi về tiếng Việt, mặc định của ứng dụng. */
export type Lang = "vi" | "en";

const isEn = (l: string) => l === "en";

export function displayLabel(lang: Lang, index: number, width: number, height: number, primary: boolean): string {
  const base = `${isEn(lang) ? "Display" : "Màn hình"} ${index + 1} (${width}×${height})`;
  return primary ? `${base} — ${isEn(lang) ? "primary" : "chính"}` : base;
}

/** Tên mục cần tải ở màn hình xin phép: mô hình nhận dạng, bộ lọc im lặng, giọng đọc. */
export function downloadName(lang: Lang, kind: "model" | "vad" | "voice", detail = ""): string {
  const en = isEn(lang);
  if (kind === "model") return en ? `${detail} model` : `Mô hình ${detail}`;
  if (kind === "vad") return en ? "Silero VAD (silence filter)" : "Silero VAD (lọc im lặng)";
  return en ? `Voice ${detail}` : `Giọng ${detail}`;
}

/** Kết quả cài hook cho trang Cài đặt. `warning` từ hooks-config (tiếng Việt, chỉ có một loại: thiếu Node.js). */
export function hookInstalledText(lang: Lang, backup?: string | null, warning?: string, runtime?: "powershell"): string {
  const en = isEn(lang);
  const ps = runtime !== "powershell" ? "" : en ? " Node.js was not found, so the hook runs with the PowerShell built into Windows." : " Không tìm thấy Node.js nên hook chạy bằng PowerShell có sẵn của Windows.";
  const warn = !warning ? "" : ` ⚠ ${en ? "Node.js was not found on PATH: hooks will not run. Install Node.js 20+ and install again." : warning}`;
  return `${en ? "Hooks installed." : "Đã cài hook."}${backup ? ` ${en ? "Backup" : "Sao lưu"}: ${backup}` : ""}${ps}${warn}`;
}
export function hookRemovedText(lang: Lang, changed: boolean, backup?: string | null): string {
  const en = isEn(lang);
  if (!changed) return en ? "No hooks to remove." : "Không có hook để gỡ.";
  return `${en ? "Hooks removed. Backup" : "Đã gỡ hook. Sao lưu"}: ${backup}`;
}
