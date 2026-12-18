/**
 * Ngôn ngữ giao diện: chỉ "vi" hoặc "en". Cài đặt có 3 trạng thái: "auto" (theo Windows, mặc định cài mới) | "vi" | "en".
 * Lưu trữ: `languageAuto` (bool) + `language` (giá trị ĐÃ RESOLVE — mọi nơi ở main/renderer chỉ so sánh với "vi"/"en", không bao giờ thấy "auto").
 */
export type Lang = "vi" | "en";
export type LanguageSetting = "auto" | Lang;

/** Chọn ngôn ngữ từ danh sách locale (vi* → vi; en* → en; ngôn ngữ khác hoặc rỗng → en). */
export function langFromLocales(locales: readonly string[] | undefined): Lang {
  for (const l of locales ?? []) {
    const base = String(l).toLowerCase().split(/[-_]/)[0];
    if (base === "vi") return "vi";
    if (base === "en") return "en";
  }
  return "en";
}

/** "auto" → theo locale Windows; "vi"/"en" → giữ nguyên; giá trị lạ → như "auto". */
export function resolveLanguage(setting: unknown, osLocales: string | readonly string[] | undefined): Lang {
  if (setting === "vi" || setting === "en") return setting;
  return langFromLocales(typeof osLocales === "string" ? [osLocales] : osLocales);
}

/** Cặp lưu trữ → giá trị 3 trạng thái cho control Cài đặt. */
export function languageSettingOf(auto: boolean, lang: Lang): LanguageSetting { return auto ? "auto" : lang; }
