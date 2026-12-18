import type { ReactNode } from "react";
import { prettyAccelerator } from "../../core/hotkey";
import { t as tr, type Key } from "../i18n";
import { Group, Row } from "../settings-ui";
import { moduleOn } from "../settings-modules";
import { sec } from "./sec";
import type { SettingsCtx } from "./ctx";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt "assistant" (Trợ lý AI) — phần CUỐI trang: Group "Phím tắt trợ lý". Hai Group đầu của trang ("Kết nối & model" và
 * "Giọng nói") là khối lõi `AssistantCore` / `VoiceCore` do Settings.tsx vẽ trước. Chủ sở hữu: ux-set-assist.
 *
 * Phím tắt KHÔNG được đặt ở đây (chỉ một nơi: trang Phím tắt): hàng này chỉ cho xem phím đang đặt và mở trang đó.
 * Hàm thuần (không hook) để `index` dùng lại cho tìm kiếm.
 */
export function AssistantHotkeys(c: SettingsCtx): ReactNode {
  const t = (k: Key) => tr(c.L, k);
  const { s } = c;
  const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
  const key = (v: string) => (v ? prettyAccelerator(v, isMac) : t("assistant.s_hkNone"));
  const keys: Array<[string, string]> = [[t("assistant.s_hkOpenAssistant"), s.assistantHotkey], [t("assistant.s_hkLive"), s.liveHotkey], [t("assistant.s_hkPush"), s.voiceHotkey]];
  return (
    <>
      {sec("hotkeys", t("assistant.s_hkGroup"))}
      <Group title={t("assistant.s_hkGroup")}>
        {!moduleOn(s.modules, "assistant") && (
          <Row title={t("assistant.s_modOffTitle")} desc={t("assistant.s_modOffDesc")}>
            <button type="button" className="pri" onClick={() => void c.set({ modules: { ...s.modules, assistant: true } })}>{t("assistant.s_modOn")}</button>
          </Row>
        )}
        <Row title={t("assistant.s_hkTitle")} desc={<>{t("assistant.s_hkDesc")}<ul className="asx-keys">{keys.map(([name, v]) => <li key={name}>{name}: <kbd>{key(v)}</kbd></li>)}</ul></>}>
          <button type="button" onClick={() => void window.island.invoke("app:settings", "#hotkeys")}>{t("assistant.s_hkOpen")}</button>
        </Row>
      </Group>
    </>
  );
}

function AssistantTab(p: SettingsTabProps) {
  return <>{AssistantHotkeys(p.ctx)}</>;
}

export const tab: SettingsTabDef = { id: "assistant", label: "assistant", icon: "chat", c1: "#c38bff", c2: "#6b5bff", Component: AssistantTab, index: (p) => AssistantHotkeys(p.ctx) };
