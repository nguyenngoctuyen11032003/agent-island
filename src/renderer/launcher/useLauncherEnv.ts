// Ngôn ngữ, sáng/tối, cỡ chữ, giảm chuyển động của cửa sổ Launcher theo cài đặt của app.
// Chỉ đặt khi cài đặt có giá trị: nếu người tích hợp đã đặt data-scheme/--ai-text-scale cho mọi cửa sổ thì không ghi đè.
import { useCallback, useEffect, useState } from "react";
import { resolveScheme, textScaleOf } from "../launcher-ui";
import type { LncLang } from "./i18n";

interface EnvSettings { language?: string; motion?: string; ui?: { scheme?: unknown; textScale?: unknown } }

export function useLauncherEnv(): { lang: LncLang; sync: () => void } {
  const [lang, setLang] = useState<LncLang>("vi");
  const sync = useCallback(() => {
    void window.island.invoke<{ settings?: EnvSettings }>("state:get").then((s) => {
      const st = s?.settings;
      if (!st) return;
      if (st.language) setLang(st.language === "en" ? "en" : "vi");
      const root = document.documentElement;
      const scheme = resolveScheme(st.ui?.scheme, window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true);
      if (scheme) root.dataset.scheme = scheme;
      const scale = textScaleOf(st.ui?.textScale);
      if (scale) root.style.setProperty("--ai-text-scale", scale);
      if (st.motion === "reduced" || st.motion === "full") root.dataset.motion = st.motion; else if (st.motion === "system") delete root.dataset.motion;
    }, () => undefined);
  }, []);
  useEffect(() => { sync(); }, [sync]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return { lang, sync };
}
