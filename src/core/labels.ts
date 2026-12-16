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
