/** Giữ `<html lang>` khớp ngôn ngữ giao diện (trình đọc màn hình chọn giọng theo đó). Idempotent, không ghi DOM khi không đổi. */
export function syncHtmlLang(lang: "vi" | "en", root: { lang: string } | null = typeof document === "undefined" ? null : document.documentElement): void {
  if (!root) return;
  const want = lang === "en" ? "en" : "vi";
  if (root.lang !== want) root.lang = want;
}
