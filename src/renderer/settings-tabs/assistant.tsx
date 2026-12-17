import { useEffect, useRef, useState } from "react";
import type { ModelInfo, ProviderId, ProviderStatus } from "../../core/provider-types";
import { fmt, usePrefs } from "../assistant/hooks";
import { Icon } from "../icons";
import { LOGIN_CMD } from "../assistant/errors";
import { mergeCustom, modelKey, providerState, togglePin, type ModelChoice } from "../assistant/models";
import { ProviderIcon, StatusDot } from "../assistant/ProviderIcon";
import { SafetyPanel } from "../assistant/SafetyPanel";
import * as io from "../assistant/transport";
import { Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt "assistant" — thuộc Agent B. Chèn vào CUỐI trang Trợ lý có sẵn (id trùng "assistant").
 * - Sở thích giao diện (model mặc định, tự động chọn, chi phí, ghim) lưu localStorage dùng chung với island (assistant/prefs.ts).
 * - Đường dẫn binary + timeout là trường của fragment `features.assistant` (Agent A). Fragment chưa khai báo trường
 *   → ô bị khóa kèm ghi chú, không giả vờ đã lưu.
 */
function AssistantSettings({ settings, t, setFeature, setMsg }: SettingsTabProps) {
  const [prefs, updatePrefs] = usePrefs();
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [arm, setArm] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const feat = (settings.features?.assistant ?? {}) as Record<string, unknown>;
  const has = (k: string) => k in feat;

  const check = () => {
    setChecking(true);
    void Promise.all([io.getProviders(), io.getModels()]).then(([p, m]) => { setProviders(p); setModels(m); setChecking(false); });
  };
  useEffect(() => { check(); return () => clearTimeout(armTimer.current); }, []);

  const all = mergeCustom(models ?? [], prefs.custom);
  const cur = prefs.model === "auto" ? "auto" : modelKey(prefs.model);
  const pickDefault = (v: string) => {
    const c: ModelChoice = v === "auto" ? "auto" : (() => { const m = all.find((x) => modelKey(x) === v); return m ? { provider: m.provider, id: m.id } : "auto"; })();
    updatePrefs((p) => ({ ...p, model: c }));
    // Mặc định phía main (features.assistant của Agent A): hỏi nhanh / lịch "hỏi" và hội thoại chưa chọn model dùng giá trị này.
    if (c !== "auto" && has("models")) {
      const prev = (feat.models ?? {}) as Record<string, unknown>;
      void setFeature("assistant", { provider: c.provider, models: { claude: String(prev.claude ?? ""), codex: String(prev.codex ?? ""), [c.provider]: c.id } });
    }
  };
  const clearHistory = async () => {
    if (!arm) { setArm(true); clearTimeout(armTimer.current); armTimer.current = setTimeout(() => setArm(false), 3000); return; }
    setArm(false);
    const l = await io.list();
    for (const c of l) await io.remove(c.id);
    updatePrefs((p) => ({ ...p, conv: {} }));
    setMsg(fmt(t("assistant.s_cleared"), { n: l.length }));
  };
  const provName = (p: ProviderId) => t(`models.${p}`);

  return (
    <Group title={t("assistant.s_group")}>
      <Row title={t("assistant.s_providers")} desc={t("assistant.s_providersDesc")} stack>
        <div className="aix-set-prov">
          {providers === null && !checking && <div className="sd">{t("models.unavailable")}</div>}
          {(providers ?? []).map((p) => {
            const s = providerState(p);
            return (
              <div key={p.id} className="aix-set-row">
                <ProviderIcon id={p.id} size={16} />
                <b>{provName(p.id)}</b>
                <StatusDot state={s} label={t(`models.st_${s}`)} />
                <span className="sd">{t(`models.st_${s}`)}{p.version ? ` · ${p.version}` : ""}</span>
                {s === "login" && <code className="aix-set-cmd">{LOGIN_CMD[p.id]}</code>}
              </div>
            );
          })}
          <button type="button" disabled={checking} onClick={check}>{checking ? t("models.checking") : t("models.recheck")}</button>
        </div>
      </Row>
      <Row title={t("assistant.s_default")} desc={t("assistant.s_defaultDesc")}>
        <select value={cur} onChange={(e) => pickDefault(e.target.value)} aria-label={t("assistant.s_default")}>
          <option value="auto">{t("models.auto")}</option>
          {(["claude", "codex"] as const).map((p) => {
            const items = all.filter((m) => m.provider === p);
            return items.length ? <optgroup key={p} label={provName(p)}>{items.map((m) => <option key={modelKey(m)} value={modelKey(m)}>{m.label || m.id}</option>)}</optgroup> : null;
          })}
          {cur !== "auto" && !all.some((m) => modelKey(m) === cur) && <option value={cur}>{cur}</option>}
        </select>
      </Row>
      <Row title={t("assistant.s_auto")} desc={t("assistant.s_autoDesc")}><Toggle on={prefs.auto} onChange={(v) => updatePrefs((p) => ({ ...p, auto: v }))} label="auto" /></Row>
      <Row title={t("assistant.s_cost")} desc={t("assistant.s_costDesc")}><Toggle on={prefs.showCost} onChange={(v) => updatePrefs((p) => ({ ...p, showCost: v }))} label="cost" /></Row>
      <Row title={t("assistant.s_pins")} desc={prefs.pins.length ? undefined : t("assistant.s_noPins")}>
        {prefs.pins.length > 0 && (
          <span className="aix-set-pins">{prefs.pins.map((k) => <button key={k} type="button" title={t("models.unpin")} aria-label={`${t("models.unpin")}: ${k}`} onClick={() => updatePrefs((p) => ({ ...p, pins: togglePin(p.pins, k) }))}>{k} <Icon name="x" size={12} /></button>)}</span>
        )}
      </Row>
      <Row title={t("assistant.s_binClaude")} desc={has("claudePath") ? t("assistant.s_binDesc") : t("assistant.s_needProvider")}>
        {has("claudePath") ? <TextIn v={String(feat.claudePath ?? "")} placeholder="claude" onCommit={(v) => void setFeature("assistant", { claudePath: v })} /> : <input disabled placeholder="claude" aria-label={t("assistant.s_binClaude")} />}
      </Row>
      <Row title={t("assistant.s_binCodex")} desc={has("codexPath") ? t("assistant.s_binDesc") : t("assistant.s_needProvider")}>
        {has("codexPath") ? <TextIn v={String(feat.codexPath ?? "")} placeholder="codex" onCommit={(v) => void setFeature("assistant", { codexPath: v })} /> : <input disabled placeholder="codex" aria-label={t("assistant.s_binCodex")} />}
      </Row>
      <Row title={t("assistant.s_timeout")} desc={has("timeoutSec") ? t("assistant.s_timeoutDesc") : t("assistant.s_needProvider")}>
        {has("timeoutSec") ? <Num v={Number(feat.timeoutSec) || 300} min={30} max={1800} unit={t("assistant.s_seconds")} set={(n) => void setFeature("assistant", { timeoutSec: n })} /> : <input disabled value="—" aria-label={t("assistant.s_timeout")} readOnly />}
      </Row>
      <Row title={t("assistant.s_inboxCtx")} desc={has("inboxContext") ? t("assistant.s_inboxCtxDesc") : t("assistant.s_needProvider")}>
        <Toggle on={feat.inboxContext === true} onChange={(v) => void setFeature("assistant", { inboxContext: v })} label="inboxContext" />
      </Row>
      <SafetyPanel />
      <Row title={t("assistant.s_clear")} desc={t("assistant.s_clearDesc")}>
        <button type="button" className={arm ? "danger" : ""} onClick={() => void clearHistory()}>{arm ? t("assistant.s_clearSure") : t("assistant.s_clearBtn")}</button>
      </Row>
    </Group>
  );
}

export const tab: SettingsTabDef = { id: "assistant", label: "assistant", icon: "chat", c1: "#c38bff", c2: "#6b5bff", Component: AssistantSettings };
