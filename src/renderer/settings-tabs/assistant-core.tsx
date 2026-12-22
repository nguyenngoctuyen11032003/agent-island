import { useEffect, useState, type ReactNode } from "react";
import type { ProviderId } from "../../core/provider-types";
import { fmt, usePrefs } from "../assistant/hooks";
import { LOGIN_CMD } from "../assistant/errors";
import { mergeCustom, modelKey, providerState, togglePin, type ModelChoice } from "../assistant/models";
import { ProviderIcon, StatusDot } from "../assistant/ProviderIcon";
import { SafetyPanel } from "../assistant/SafetyPanel";
import * as io from "../assistant/transport";
import { t as tr, type Key } from "../i18n";
import { Icon } from "../icons";
import { ConfirmButton, Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import { defaultPatch, effectiveProvider, migrateChoice, readStoredPrefs, refreshAssistantData, syncPatch, useAssistantData, validCliPath } from "./assistant-data";
import { ProviderSetup } from "./provider-setup";
import { sec } from "./sec";
import type { SettingsCtx } from "./ctx";
import "./assistant-settings.css";
import { isRealKey } from "../i18n/ime";
import { WorkSettings } from "../assistant/WorkSettings";
import { MemoryPanel } from "../assistant/MemoryPanel";

/**
 * Group "Kết nối & model" của trang Trợ lý AI: một hàng Nhà cung cấp (Claude + Codex: trạng thái + đường dẫn), một hàng Model mặc định
 * (nguồn sự thật duy nhất, xem assistant-data.ts), cách kết nối Claude (CLI/API), giới hạn, riêng tư, xóa lịch sử.
 * Chủ sở hữu: ux-set-assist. Hàm thuần, GỌI trực tiếp `AssistantCore(ctx)` (không dùng như thẻ, không hook): xem ctx.ts.
 * Các hàng cần trạng thái/hook là thành phần LÁ nằm trong `children` của Row (collectEntries chỉ đọc props của Row nên vẫn tìm thấy hàng).
 */
export function AssistantCore(c: SettingsCtx): ReactNode {
  const { s, d, vi, dv, set, key, setKey, saveKey, busy, working, load } = c;
  const t = (k: Key) => tr(c.L, k);
  const feat = (s.features?.assistant ?? {}) as Record<string, unknown>;
  return (
    <>
      {sec("connect", t("assistant.s_group"))}
      <Group title={t("assistant.s_group")}>
        <Row title={t("assistant.s_providers")} desc={t("assistant.s_providersDesc")} stack><ProviderList c={c} /></Row>
        <Row title={t("assistant.s_mode")} def={dv("assistantProvider", undefined, { cli: "CLI" })} desc={t("assistant.s_modeDesc")}><ModeSwitch c={c} /></Row>
        {s.assistantProvider === "api" && (
          <Row title="API key" desc={d.hasApiKey ? (vi ? "Đã lưu, mã hóa bằng kho khóa của hệ điều hành." : "Stored, encrypted by the OS keystore.") : (vi ? "Chưa có. Dùng API tính phí riêng, chỉ gửi câu hỏi tới api.anthropic.com." : "None yet. Billed API; only your question goes to api.anthropic.com.")}>
            <div className="inline">
              <input type="password" placeholder="sk-ant-…" aria-label="API key" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (isRealKey(e) && key.trim()) void saveKey(); }} />
              <button disabled={!key.trim() || busy === "key"} onClick={() => void saveKey()}>{busy === "key" ? working : (vi ? "Lưu" : "Save")}</button>
              {d.hasApiKey && <ConfirmButton label={vi ? "Xóa" : "Remove"} confirm={vi ? "Xóa key?" : "Remove key?"} onConfirm={async () => { await window.island.invoke("assistant:set-key", null); void load(); }} />}
            </div>
          </Row>
        )}
        <Row title={t("assistant.s_default")} def={c.ts("def.label", { v: t("models.auto") })} desc={t("assistant.s_defaultDesc")}><DefaultModel c={c} /></Row>
        <Row title={t("assistant.s_auto")} desc={t("assistant.s_autoDesc")}><PrefToggle field="auto" /></Row>
        <Row title={t("assistant.s_cost")} desc={t("assistant.s_costDesc")}><PrefToggle field="showCost" /></Row>
        <PinsRow c={c} />
        <Row title={vi ? "Cho phép tra web (chỉ đọc)" : "Allow read-only web search"} def={dv("assistantWeb")} desc={vi ? "Dùng khi trả lời và cho lịch “hỏi Claude”. Mặc định tắt." : "Used for answers and scheduled asks. Off by default."}><Toggle on={s.assistantWeb} onChange={(v) => set({ assistantWeb: v })} label="web" /></Row>
        <Row title={vi ? "Kèm trạng thái agent" : "Include agent status"} def={dv("assistantWithAgents")} desc={vi ? "Gửi kèm tình trạng các phiên Claude/Codex để trợ lý trả lời được “agent đang làm gì”." : "Send your Claude/Codex session status so the assistant can answer about them."}><Toggle on={s.assistantWithAgents !== false} onChange={(v) => set({ assistantWithAgents: v })} label="agents" /></Row>
        <Row title={t("assistant.s_inboxCtx")} desc={t("assistant.s_inboxCtxDesc")}><Toggle on={feat.inboxContext === true} onChange={(v) => void set({ features: { assistant: { inboxContext: v } } })} label="inboxContext" /></Row>
        <Row title={t("assistant.s_memCtx")} desc={t("assistant.s_memCtxDesc")}><Toggle on={feat.memoryContext === true} onChange={(v) => void set({ features: { assistant: { memoryContext: v } } })} label="memoryContext" /></Row>
        <Row title={t("assistant.s_mem")} desc={t("assistant.s_memDesc")}><MemoryPanel /></Row>
        <Row title={t("assistant.s_autoAct")} desc={t("assistant.s_autoActDesc")}><Toggle on={feat.autoAct !== false} onChange={(v) => void set({ features: { assistant: { autoAct: v } } })} label="autoAct" /></Row>
        <Row title={t("assistant.s_workLevel")} desc={t("assistant.s_workLevelDesc")}>
          <select aria-label={t("assistant.s_workLevel")} value={feat.workLevel === "ask" || feat.workLevel === "edits" ? feat.workLevel : "full"} onChange={(e) => void set({ features: { assistant: { workLevel: e.target.value } } })}>
            <option value="full">{t("assistant.s_workLevel_full")}</option>
            <option value="edits">{t("assistant.s_workLevel_edits")}</option>
            <option value="ask">{t("assistant.s_workLevel_ask")}</option>
          </select>
        </Row>
        <Row title={t("assistant.s_workModel")} desc={t("assistant.s_workModelDesc")}>
          <select aria-label={t("assistant.s_workModel")} value={feat.workModel === "deep" ? "deep" : ""} onChange={(e) => void set({ features: { assistant: { workModel: e.target.value } } })}>
            <option value="">{t("assistant.s_workModel_default")}</option>
            <option value="deep">{t("assistant.s_workModel_deep")}</option>
          </select>
        </Row>
        <Row title={vi ? "Giới hạn token / ngày" : "Daily token limit"} def={dv("assistantDailyTokens")} desc={vi ? "0 = không giới hạn." : "0 = unlimited."}><Num v={s.assistantDailyTokens} min={0} set={(n) => set({ assistantDailyTokens: n })} /></Row>
        <Row title={t("assistant.s_timeout")} desc={t("assistant.s_timeoutDesc")}><Num v={Number(feat.timeoutSec) || 300} min={30} max={1800} unit={t("assistant.s_seconds")} set={(n) => void set({ features: { assistant: { timeoutSec: n } } })} /></Row>
        <Row title={t("assistant.safeTitle")} desc={t("assistant.safeDesc")} stack><div className="asx-box"><SafetyPanel embedded /></div></Row>
        <Row title={t("assistant.s_clear")} desc={t("assistant.s_clearDesc")}><ClearHistory c={c} /></Row>
      </Group>
      {WorkSettings(c)}
    </>
  );
}

/* ------------------------------------------------------------------ thành phần lá (có hook) */

/** Cách kết nối Claude (CLI/API): chỉ áp cho Claude → khóa khi provider mặc định là Codex. */
function ModeSwitch({ c }: { c: SettingsCtx }) {
  const [prefs] = usePrefs();
  const t = (k: Key) => tr(c.L, k);
  const off = effectiveProvider(prefs.model, c.s) === "codex";
  const cur = c.s.assistantProvider;
  return (
    <div className="seg" role="group" aria-label={t("assistant.s_mode")} title={off ? t("assistant.s_modeCodex") : undefined}>
      <button type="button" className={cur === "cli" ? "on" : ""} aria-pressed={cur === "cli"} disabled={off} onClick={() => void c.set({ assistantProvider: "cli" })}>CLI</button>
      <button type="button" className={cur === "api" ? "on" : ""} aria-pressed={cur === "api"} disabled={off} onClick={() => void c.set({ assistantProvider: "api" })}>API key</button>
      {off && <span className="aix-sr" role="note">{t("assistant.s_modeCodex")}</span>}
    </div>
  );
}

/** Hàng Nhà cung cấp: Claude + Codex, mỗi nhà một thẻ: trạng thái thật (chat:providers), phiên bản, đường dẫn tìm thấy, ô đặt đường dẫn riêng. */
function ProviderList({ c }: { c: SettingsCtx }) {
  const t = (k: Key) => tr(c.L, k);
  const { providers, checking } = useAssistantData();
  const [prefs] = usePrefs();
  const [bad, setBad] = useState<Partial<Record<ProviderId, boolean>>>({});
  const def = effectiveProvider(prefs.model, c.s);
  const feat = (c.s.features?.assistant ?? {}) as Record<string, unknown>;
  const api = c.s.assistantProvider === "api";
  const savePath = async (id: ProviderId, v: string) => {
    if (!validCliPath(v)) { setBad((b) => ({ ...b, [id]: true })); return; }
    setBad((b) => ({ ...b, [id]: false }));
    await c.set({ features: { assistant: { [id === "claude" ? "claudePath" : "codexPath"]: v } } });
    refreshAssistantData();
  };
  return (
    <div className="asx-box">
      <ul className="aix-set-prov asx-prov">
        {providers === null && !checking && <li className="sd">{t("models.unavailable")}</li>}
        {(["claude", "codex"] as const).map((id) => {
          const p = providers?.find((x) => x.id === id);
          const st = providerState(p);
          const label = checking && !p ? t("models.checking") : t(`models.st_${st}`);
          const path = String(feat[id === "claude" ? "claudePath" : "codexPath"] ?? "");
          return (
            <li key={id} className="asx-prov-i" data-provider={id}>
              <div className="asx-prov-h">
                <ProviderIcon id={id} size={16} />
                <b>{t(`models.${id}`)}</b>
                <StatusDot state={st} label={label} />
                <span className="sd">{label}{p?.version ? ` · ${p.version}` : ""}</span>
                {def === id && <span className="asx-chip">{t("assistant.s_isDefault")}</span>}
                {st === "login" && <code className="aix-set-cmd">{LOGIN_CMD[id]}</code>}
              </div>
              <ProviderSetup id={id} p={p} hasCustomPath={!!path} L={c.L} />
              <div className="asx-prov-f">
                <TextIn v={path} placeholder={p?.binaryPath || id} label={`${t("assistant.s_path")} ${t(`models.${id}`)} CLI`} onCommit={(v) => void savePath(id, v)} />
              </div>
              {bad[id] && <div className="sd asx-prov-n err" role="alert">{t("assistant.s_pathBad")}</div>}
              {!bad[id] && p?.binaryPath && <div className="sd asx-prov-n">{fmt(t("assistant.s_found"), { p: p.binaryPath })}</div>}
              {!bad[id] && p && !p.installed && !path && <div className="sd asx-prov-n">{t("assistant.s_notFound")}</div>}
              {id === "claude" && api && <div className="sd asx-prov-n">{t("assistant.s_usingApi")}</div>}
            </li>
          );
        })}
      </ul>
      <div className="asx-foot"><button type="button" disabled={checking} onClick={refreshAssistantData}>{checking ? t("models.checking") : t("models.recheck")}</button></div>
    </div>
  );
}

/**
 * Model mặc định (nguồn sự thật duy nhất). Hiển thị lựa chọn của khung chat (localStorage, usePrefs); mỗi lần đổi — và mỗi lần
 * thấy main lệch — ghi provider + model sang main (features.assistant) và `assistantModel` (Claude) cho khớp.
 * Lần đầu, nếu người dùng từng đặt model ở hàng cũ mà localStorage chưa có thì di trú lên.
 */
function DefaultModel({ c }: { c: SettingsCtx }) {
  const t = (k: Key) => tr(c.L, k);
  const [prefs, updatePrefs] = usePrefs();
  const { models } = useAssistantData();
  const all = mergeCustom(models ?? [], prefs.custom);
  const apiOn = c.s.assistantProvider === "api";
  const cur = prefs.model === "auto" ? "auto" : modelKey(prefs.model);
  const feat = JSON.stringify(c.s.features?.assistant ?? null);
  useEffect(() => {
    const mig = migrateChoice(readStoredPrefs(), c.s);
    if (mig) { updatePrefs((p) => ({ ...p, model: mig })); return; }
    const patch = syncPatch(prefs.model, c.s);
    if (patch) void c.set(patch);
  }, [prefs.model, c.s.assistantModel, feat]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (v: string) => {
    let choice: ModelChoice = "auto";
    if (v !== "auto") {
      const m = all.find((x) => modelKey(x) === v);
      if (m) choice = { provider: m.provider, id: m.id };
      else if (v.startsWith("claude/") && c.models.some((x) => `claude/${x.id}` === v)) choice = { provider: "claude", id: v.slice(7) };
    }
    updatePrefs((p) => ({ ...p, model: choice }));
    const patch = defaultPatch(choice, c.s);
    if (patch) void c.set(patch);
  };
  const provName = (p: ProviderId) => t(`models.${p}`);
  const apiExtra = c.models.filter((m) => !all.some((x) => x.provider === "claude" && x.id === m.id));
  return (
    <div className="inline">
      <select value={cur} onChange={(e) => pick(e.target.value)} aria-label={t("assistant.s_default")}>
        <option value="auto">{t("models.auto")}</option>
        {(["claude", "codex"] as const).map((p) => {
          const items = all.filter((m) => m.provider === p);
          return items.length ? <optgroup key={p} label={provName(p)}>{items.map((m) => <option key={modelKey(m)} value={modelKey(m)}>{m.label || m.id}</option>)}</optgroup> : null;
        })}
        {apiExtra.length > 0 && <optgroup label={t("assistant.s_apiModels")}>{apiExtra.map((m) => <option key={m.id} value={`claude/${m.id}`}>{m.name}</option>)}</optgroup>}
        {cur !== "auto" && !all.some((m) => modelKey(m) === cur) && !apiExtra.some((m) => `claude/${m.id}` === cur) && <option value={cur}>{cur.replace(/^[a-z]+\//, "") || cur}</option>}
      </select>
      {apiOn && (
        <button type="button" disabled={!c.d.hasApiKey || c.busy === "models"} title={c.d.hasApiKey ? undefined : t("assistant.s_apiNeedKey")}
          onClick={() => void c.run("models", async () => {
            const r = await window.island.invoke<{ ok: boolean; models?: Array<{ id: string; name: string }>; message?: string }>("assistant:models");
            if (r.ok) { c.setModels(r.models ?? []); c.setMsg(fmt(t("assistant.s_apiLoaded"), { n: (r.models ?? []).length })); } else c.setMsg(r.message ?? "!");
          })}>{c.busy === "models" ? t("assistant.s_apiLoading") : t("assistant.s_apiLoad")}</button>
      )}
    </div>
  );
}

function PrefToggle({ field }: { field: "auto" | "showCost" }) {
  const [prefs, updatePrefs] = usePrefs();
  return <Toggle on={prefs[field]} onChange={(v) => updatePrefs((p) => ({ ...p, [field]: v }))} label={field} />;
}

/** Chỉ có hàng này khi đã ghim model (không có thì không có gì để chỉnh): ghim làm trong ô chọn model của khung chat. */
function PinsRow({ c }: { c: SettingsCtx }) {
  const t = (k: Key) => tr(c.L, k);
  const [prefs, updatePrefs] = usePrefs();
  if (!prefs.pins.length) return null;
  return (
    <Row title={t("assistant.s_pins")} desc={t("assistant.s_pinsDesc")}>
      <span className="asx-pins">
        {prefs.pins.map((k) => <button key={k} type="button" title={t("models.unpin")} aria-label={`${t("models.unpin")}: ${k}`} onClick={() => updatePrefs((p) => ({ ...p, pins: togglePin(p.pins, k) }))}>{k} <Icon name="x" size={12} /></button>)}
      </span>
    </Row>
  );
}

function ClearHistory({ c }: { c: SettingsCtx }) {
  const t = (k: Key) => tr(c.L, k);
  const [, updatePrefs] = usePrefs();
  return (
    <ConfirmButton label={t("assistant.s_clearBtn")} confirm={t("assistant.s_clearSure")} onConfirm={async () => {
      const l = await io.list();
      for (const x of l) await io.remove(x.id);
      updatePrefs((p) => ({ ...p, conv: {} }));
      c.setMsg(fmt(t("assistant.s_cleared"), { n: l.length }));
    }} />
  );
}
