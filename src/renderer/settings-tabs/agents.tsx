import { useMemo } from "react";
import { DEFAULT_AGENTS_SETTINGS, RULE_EXPIRIES, type AgentsSettings, type RuleScopeKind } from "../../core/agent-types";
import type { PairingSettings } from "../../core/m7-types";
import { AdaptersSection } from "../adapters";
import { PhoneSection } from "../PhoneSection";
import type { Key } from "../i18n";
import { PermSettings } from "../perm";
import { RemoteSection } from "../remote";
import { Group, Num, Row, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt › Agent (M6): quy tắc "Luôn cho phép" + nhật ký, adapter của từng agent, môi trường từ xa, cảnh báo phiên, điện thoại.
 * Mọi nhóm lưu qua settings:set { features: { agents: { <nhóm>: … } } }; main gộp NÔNG theo namespace nên mỗi lần gửi CẢ nhóm.
 */
const SCOPES: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];

/** Gộp giá trị đã lưu với mặc định (main đã validate; đây chỉ để không vỡ khi thiếu nhóm). */
function mergeAgents(raw: unknown): AgentsSettings {
  const r = (raw ?? {}) as Partial<AgentsSettings>;
  const d = DEFAULT_AGENTS_SETTINGS;
  return {
    ...d, ...r,
    rules: { ...d.rules, ...r.rules }, insight: { ...d.insight, ...r.insight, anomaly: { ...d.insight.anomaly, ...r.insight?.anomaly } },
    sessions: { ...d.sessions, ...r.sessions }, remote: { ...d.remote, ...r.remote }, adapters: { ...d.adapters, ...r.adapters }, phone: { ...d.phone, ...r.phone },
  } as AgentsSettings;
}

function AgentsSettingsPage(p: SettingsTabProps) {
  const { settings, lang, t, setFeature, setMsg } = p;
  const a = useMemo(() => mergeAgents(settings.features?.agents), [settings.features?.agents]);
  const save = (patch: Record<string, unknown>) => { void setFeature("agents", patch).catch(() => setMsg(t("agents.saveFail" as Key))); };
  const k = (x: string) => t(`agents.${x}` as Key);
  const ins = a.insight;
  return (
    <>
      <PermSettings lang={lang} settings={settings} setFeature={setFeature} setMsg={setMsg} saveFailMessage={k("saveFail")} />
      <Group title={k("rulesTitle")}>
        <Row title={k("defScope")} desc={k("defScopeD")}>
          <select value={a.rules.defaultScope} aria-label={k("defScope")} onChange={(e) => save({ rules: { ...a.rules, defaultScope: e.target.value } })}>
            {SCOPES.map((s) => <option key={s} value={s}>{k(`scope_${s.replace("-", "_")}`)}</option>)}
          </select>
        </Row>
        <Row title={k("defExpiry")}>
          <select value={a.rules.defaultExpiry} aria-label={k("defExpiry")} onChange={(e) => save({ rules: { ...a.rules, defaultExpiry: e.target.value } })}>
            {RULE_EXPIRIES.map((x) => <option key={x} value={x}>{k(`exp_${x}`)}</option>)}
          </select>
        </Row>
      </Group>
      <Group title={k("insightTitle")}>
        <Row title={k("summary")} desc={k("summaryD")}><Toggle on={ins.completionSummary} onChange={(v) => save({ insight: { ...ins, completionSummary: v } })} label="summary" /></Row>
        <Row title={k("contextWarn")} desc={k("contextWarnD")}><Num v={ins.contextWarnPct} min={50} max={99} unit="%" set={(n) => save({ insight: { ...ins, contextWarnPct: n } })} /></Row>
        <Row title={k("usageWarn")} desc={k("usageWarnD")}><Toggle on={ins.usageWarn} onChange={(v) => save({ insight: { ...ins, usageWarn: v } })} label="usage" /></Row>
        <Row title={k("anomaly")} desc={k("anomalyD")}><Toggle on={ins.anomaly.enabled} onChange={(v) => save({ insight: { ...ins, anomaly: { ...ins.anomaly, enabled: v } } })} label="anomaly" /></Row>
        {ins.anomaly.enabled && (
          <>
            <Row title={k("repeatFail")}><Num v={ins.anomaly.repeatFail} min={2} max={20} set={(n) => save({ insight: { ...ins, anomaly: { ...ins.anomaly, repeatFail: n } } })} /></Row>
            <Row title={k("longRun")}><Num v={ins.anomaly.longRunMin} min={2} max={240} set={(n) => save({ insight: { ...ins, anomaly: { ...ins.anomaly, longRunMin: n } } })} /></Row>
          </>
        )}
      </Group>
      <Group title={k("sessionsTitle")}>
        <Row title={k("hideOlder")} desc={k("hideOlderD")}><Num v={a.sessions.hideOlderHours} min={0} max={720} unit={k("hours")} set={(n) => save({ sessions: { ...a.sessions, hideOlderHours: n } })} /></Row>
      </Group>
      <PhoneSection vi={lang === "vi"} enabled={!!settings.approveFromIsland} settings={settings.features?.pairing as Partial<PairingSettings> | undefined} onSettings={(patch) => setFeature("pairing", patch)} />
      <AdaptersSection lang={lang} enabled={a.adapters} onToggle={(id, on) => save({ adapters: { ...a.adapters, [id]: on } })} />
      <RemoteSection lang={lang} settings={a.remote} save={(patch) => save({ remote: { ...a.remote, ...patch } })} />
    </>
  );
}

export const tab: SettingsTabDef = { id: "agents", label: "agents.page" as Key, icon: "agent", c1: "#5b8cff", c2: "#8a5bff", Component: AgentsSettingsPage };
