import { useMemo } from "react";
import { Icon } from "../icons";
import type { Key } from "../i18n";
import { profile } from "../profiles/client";
import { makeTp } from "../profiles/i18n";
import { ProfilesSettingsView } from "../profiles/settings/ProfilesSettingsView";
import { profileOtherHotkeys } from "../profiles/settings/other-hotkeys";
import { usePrefs } from "../profiles/settings/usePrefs";
import { Skeleton, ErrorState } from "../design";
import { Group, Row } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt › Hồ sơ (vùng M4-ui). Đọc/ghi qua kênh profile:settings / setSettings / save / … (KHÔNG qua settings.features:
 * cài đặt hồ sơ do module profiles ở main giữ và kiểm tra). Mọi thay đổi gửi ngay; lỗi hiện ở đầu trang (setMsg).
 */
function ProfilesSettingsPage({ lang, setMsg, settings, ctx }: SettingsTabProps) {
  const t = useMemo(() => makeTp(lang), [lang]);
  const p = usePrefs();
  // Một khung bọc cố định cho cả ba trạng thái: đổi từ khung chờ sang nội dung không chạy lại hoạt ảnh vào trang (`.pane > *`).
  return (
    <div className="prf-host" aria-busy={p.status === "loading" || undefined}>
      {p.status === "loading" ? <Group title={t("page")}><Skeleton rows={3} label={t("s_loading")} /><Row note title={t("s_loading")} /></Group>
        : p.status === "error" ? <Group title={t("page")}><ErrorState title={t("s_loadFail")} retryLabel={t("retry")} onRetry={p.reload} /></Group>
        : (
          <ProfilesSettingsView lang={lang} settings={p.settings} profiles={p.profiles} actions={profile} setMsg={setMsg} hotkeyFailed={ctx.d.hotkeyFailed} otherHotkeys={profileOtherHotkeys(settings, lang === "vi")}
            onChanged={(next) => { if (next) p.accept(next); p.reload(); }} />
        )}
    </div>
  );
}

// Trang mới "Hồ sơ" (id không trùng trang có sẵn). Màu ô icon theo tông các trang có sẵn.
export const tab: SettingsTabDef | null = {
  id: "profiles",
  label: "profiles.page" as Key,
  icon: ({ size }) => <Icon name="focus" size={size} />,
  c1: "#7b8cff", c2: "#b07bff",
  Component: ProfilesSettingsPage,
};
