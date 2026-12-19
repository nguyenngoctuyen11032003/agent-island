import { useCallback, useEffect, useState } from "react";
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from "../../core/inbox-ipc";
import type { Key } from "../i18n";
import { inbox } from "../inbox/client";
import { InboxIcon } from "../inbox/icons";
import { ti, type InboxKey } from "../inbox/i18n";
import { Skeleton, ErrorState } from "../design";
import { ConfirmButton, Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import { parseList } from "./peeks";
import type { SettingsTabDef, SettingsTabProps } from "./types";

type Load = { s: "loading" } | { s: "error" } | { s: "ok"; v: InboxSettings };

/**
 * Trang Cài đặt › Hộp thư (vùng M2-ui). Đọc/ghi qua kênh inbox:settings / inbox:setSettings (KHÔNG qua settings.features:
 * cài đặt hộp thư do module inbox ở main giữ và kiểm tra). Lưu bền mặc định TẮT; bật phải qua bước xác nhận có giải thích.
 */
function InboxSettingsPage({ lang, setMsg }: SettingsTabProps) {
  const t = (k: InboxKey) => ti(lang, k);
  const [load, setLoad] = useState<Load>({ s: "loading" });
  const [asking, setAsking] = useState(false);

  const fetch = useCallback(() => {
    setLoad({ s: "loading" });
    inbox.settings().then((v) => setLoad({ s: "ok", v: { ...DEFAULT_INBOX_SETTINGS, ...v } }), () => setLoad({ s: "error" }));
  }, []);
  useEffect(fetch, [fetch]);

  if (load.s === "loading") return <Group title={t("page")}><Skeleton rows={3} label={t("s_loading")} /><Row note title={t("s_loading")} /></Group>;
  if (load.s === "error") {
    return (
      <Group title={t("page")}>
        <ErrorState title={t("s_loadFail")} retryLabel={t("retry")} onRetry={fetch} />
      </Group>
    );
  }
  const f = load.v;
  const save = async (patch: Partial<InboxSettings>) => {
    try {
      const v = await inbox.setSettings(patch);
      setLoad({ s: "ok", v: { ...DEFAULT_INBOX_SETTINGS, ...(v ?? { ...f, ...patch }) } });
    } catch { setMsg(t("s_saveFail")); }
  };
  const persist = (on: boolean) => { if (on) setAsking(true); else void save({ persist: false }); };

  return (
    <>
      <Group title={t("s_storage")}>
        <Row title={t("s_persist")} desc={<span className={f.persist ? undefined : "inb-s-warn"}>{t(f.persist ? "s_persistOn" : "s_persistOff")}</span>}>
          <Toggle on={f.persist} onChange={persist} label={t("s_persist")} />
        </Row>
        {asking && !f.persist && (
          <Row title={t("s_persistConfirmTitle")} desc={t("s_persistConfirmBody")} stack>
            <div className="pk-actions">
              <button className="primary" onClick={() => { setAsking(false); void save({ persist: true }); }}>{t("s_agree")}</button>
              <button onClick={() => setAsking(false)}>{t("s_cancel")}</button>
            </div>
          </Row>
        )}
        <Row title={t("s_retMsg")}><Num v={f.retentionDaysMessages} min={1} max={365} unit={t("s_days")} set={(n) => void save({ retentionDaysMessages: n })} /></Row>
        <Row title={t("s_retCal")}><Num v={f.retentionDaysCalendar} min={1} max={365} unit={t("s_days")} set={(n) => void save({ retentionDaysCalendar: n })} /></Row>
        <Row title={t("s_maxItems")}><Num v={f.maxItems} min={1000} max={100000} set={(n) => void save({ maxItems: n })} /></Row>
      </Group>

      <Group title={t("s_people")}>
        <Row title={t("s_vip")} desc={t("s_vipDesc")} stack>
          <TextIn v={f.vipNames.join(", ")} placeholder="Nguyễn Văn A, Sếp" onCommit={(s) => void save({ vipNames: parseList(s, false) })} />
        </Row>
        <Row title={t("s_keywords")} desc={t("s_keywordsDesc")} stack>
          <TextIn v={f.keywords.join(", ")} placeholder="gấp, khẩn, deadline" onCommit={(s) => void save({ keywords: parseList(s, false) })} />
        </Row>
      </Group>

      <Group title={t("s_privacy")}>
        <Row title={t("s_sensitive")} desc={t("s_sensitiveDesc")} stack>
          <TextIn v={f.sensitiveKeywords.join(", ")} placeholder="otp, mật khẩu" onCommit={(s) => void save({ sensitiveKeywords: parseList(s, true) })} />
        </Row>
        <Row title={t("s_showSens")} desc={t("s_showSensDesc")}>
          <Toggle on={f.showSensitive} onChange={(v) => void save({ showSensitive: v })} label={t("s_showSens")} />
        </Row>
        <Row title={t("s_mask")} desc={t("s_maskDesc")}>
          <Toggle on={f.maskWhenSharing} onChange={(v) => void save({ maskWhenSharing: v })} label={t("s_mask")} />
        </Row>
      </Group>

      <Group title={t("s_data")}>
        <Row title={t("wipe")} desc={t("s_wipeDesc")}>
          <ConfirmButton label={t("wipe")} confirm={t("wipeConfirm")} onConfirm={() => inbox.wipe().then((ok) => setMsg(t(ok ? "wipeDone" : "actionFailed")), () => setMsg(t("actionFailed")))} />
        </Row>
      </Group>
    </>
  );
}

// Trang mới "Hộp thư" (id không trùng trang có sẵn). Màu ô icon theo tông các trang có sẵn.
export const tab: SettingsTabDef | null = { id: "inbox", label: "inbox.page" as Key, icon: InboxIcon, c1: "#4aa3ff", c2: "#7b8cff", Component: InboxSettingsPage };
