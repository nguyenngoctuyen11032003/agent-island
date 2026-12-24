import { useMemo, type ReactNode } from "react";
import { DEFAULT_AGENTS_SETTINGS, RULE_EXPIRIES, type AgentId, type AgentsSettings, type RuleScopeKind } from "../../core/agent-types";
import type { PairingSettings } from "../../core/m7-types";
import { AdaptersSection } from "../adapters";
import { PhoneSection } from "../PhoneSection";
import type { Key } from "../i18n";
import { PermSettings } from "../perm";
import { RemoteSection } from "../remote";
import { Group, Num, Row, Slider, TextIn, Toggle } from "../settings-ui";
import { HotkeyInput } from "../HotkeyInput";
import { DEFAULT_CUE_SETTINGS, type CueId, type CueSettings } from "../../core/cue-center";
import { playCue } from "../sound";
import { coreHotkeys, featureHotkeys } from "../profiles/settings/other-hotkeys";
import { CodexSettings, codexIndex } from "./codex";
import { ApproveOnIsland, HookClaude } from "./hook-claude";
import { sec } from "./sec";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Mục Agent của trang Cài đặt › Trợ lý & Agent. Các mục (mốc `sec`) theo thứ tự, mỗi cài đặt chỉ nằm MỘT nơi:
 *  - `chung`   : Allow/Deny trên island, quy tắc "Luôn cho phép" + nhật ký, mặc định phạm vi/hạn, tóm tắt & cảnh báo, phiên (âm báo, im lặng, ẩn phiên cũ);
 *  - `claude`  : hook Claude Code (cài/gỡ/trạng thái; MỘT chỗ cài duy nhất);
 *  - `codex`   : toàn bộ trang Codex cũ (alias `#codex` cuộn tới mốc này);
 *  - `khac`    : Gemini/Cursor/Copilot/OpenCode/Aider (Claude/Codex không lặp lại);
 *  - `tu-xa`   : môi trường từ xa (WSL/SSH) + ghép đôi điện thoại.
 * Mọi nhóm lưu qua settings:set { features: { agents: { <nhóm>: … } } }; main gộp NÔNG theo namespace nên mỗi lần gửi CẢ nhóm.
 */
const SCOPES: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];
/** Agent đã có mục riêng nên AdaptersSection không lặp lại. */
const OWN_SECTION: readonly AgentId[] = ["claude", "codex"];

/** Gộp giá trị đã lưu với mặc định (main đã validate; đây chỉ để không vỡ khi thiếu nhóm). */
function mergeAgents(raw: unknown): AgentsSettings {
  const r = (raw ?? {}) as Partial<AgentsSettings>;
  const d = DEFAULT_AGENTS_SETTINGS;
  return {
    ...d, ...r,
    rules: { ...d.rules, ...r.rules }, insight: { ...d.insight, ...r.insight, anomaly: { ...d.insight.anomaly, ...r.insight?.anomaly } },
    sessions: { ...d.sessions, ...r.sessions }, remote: { ...d.remote, ...r.remote }, adapters: { ...d.adapters, ...r.adapters }, notify: { ...d.notify, ...r.notify },
  } as AgentsSettings;
}

type Save = (patch: Record<string, unknown>) => void;
type K = (x: string) => string;

/** Các nhóm thuần của mục Chung (không hook) — trang vẽ chúng, và `index` (tìm kiếm) gọi lại đúng các hàm này. */
function rulesGroup(a: AgentsSettings, k: K, save: Save): ReactNode {
  return (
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
  );
}

function insightGroup(a: AgentsSettings, k: K, save: Save): ReactNode {
  const ins = a.insight;
  return (
    <Group title={k("insightTitle")}>
      <Row title={k("notifyOnDone")} desc={k("notifyOnDoneD")}><Toggle on={a.notify.onDone} onChange={(v) => save({ notify: { ...a.notify, onDone: v } })} label="notifyOnDone" /></Row>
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
  );
}

function sessionsGroup(p: SettingsTabProps, a: AgentsSettings, k: K, save: Save): ReactNode {
  const { s, set, dv } = p.ctx;
  return (
    <Group title={k("sessionsTitle")}>
      <Row title={k("sound")} def={dv("sound")} desc={k("soundD")}><Toggle on={s.sound} onChange={(v) => void set({ sound: v })} label="sound" /></Row>
      <Row title={k("stale")} def={dv("staleSec", "s")} desc={k("staleD")}><Num v={s.staleSec} min={30} max={1800} unit="s" set={(n) => void set({ staleSec: n })} /></Row>
      <Row title={k("hideOlder")} desc={k("hideOlderD")}><Num v={a.sessions.hideOlderHours} min={0} max={720} unit={k("hours")} set={(n) => save({ sessions: { ...a.sessions, hideOlderHours: n } })} /></Row>
      <Row title={k("nextHotkey")} desc={k("nextHotkeyD")}>
        <HotkeyInput v={a.sessions.nextNeedsHotkey} vi={p.lang === "vi"} def={DEFAULT_AGENTS_SETTINGS.sessions.nextNeedsHotkey}
          failed={p.ctx.d.hotkeyFailed} others={[...coreHotkeys(p.settings as Record<string, unknown>, p.lang === "vi"), ...featureHotkeys(p.settings as Record<string, unknown>, p.lang === "vi", "nextNeeds")]}
          onChange={(v) => save({ sessions: { ...a.sessions, nextNeedsHotkey: v } })} />
      </Row>
    </Group>
  );
}

/** Âm báo theo từng sự kiện (features.sound): mỗi loại một tiếng riêng, có nút nghe thử. Công tắc chung nằm ở nhóm "Phiên và âm báo". */
function soundGroup(p: SettingsTabProps, k: K): ReactNode {
  const c: CueSettings = { ...DEFAULT_CUE_SETTINGS, ...(p.settings.features?.sound as Partial<CueSettings> | undefined) };
  const save: Save = (patch) => { void p.setFeature("sound", patch).catch(() => p.setMsg(p.t("agents.saveFail" as Key))); };
  const off = p.ctx.s.sound ? undefined : k("cueMasterOff");
  const event = (cue: CueId, title: string, desc: string) => (
    <Row title={title} desc={desc} off={off}>
      <div className="inline">
        <button type="button" aria-label={`${k("cuePreview")}: ${title}`} onClick={() => playCue(cue, c.volume / 100)}>{k("cuePreview")}</button>
        <Toggle on={c[cue]} onChange={(v) => save({ [cue]: v })} label={title} />
      </div>
    </Row>
  );
  return (
    <Group title={k("cueTitle")}>
      <Row title={k("cueVolume")} desc={k("cueVolumeD")}><Slider v={c.volume} min={0} max={100} step={5} unit="%" label={k("cueVolume")} onCommit={(n) => save({ volume: n })} /></Row>
      {event("need", k("cueNeed"), k("cueNeedD"))}
      <Row title={k("cueRepeat")} desc={k("cueRepeatD")}><Toggle on={c.repeatNeed} onChange={(v) => save({ repeatNeed: v })} label="repeatNeed" /></Row>
      {event("done", k("cueDone"), k("cueDoneD"))}
      <Row title={k("cueDoneMin")} desc={k("cueDoneMinD")}><Num v={c.doneMinSec} min={0} max={600} unit="s" set={(n) => save({ doneMinSec: n })} /></Row>
      {event("error", k("cueError"), k("cueErrorD"))}
      {event("stopped", k("cueStopped"), k("cueStoppedD"))}
      {event("limit", k("cueLimit"), k("cueLimitD"))}
      {event("reminder", k("cueReminder"), k("cueReminderD"))}
      <Row title={k("cueAway")} desc={k("cueAwayD")}><Toggle on={c.awayRecap} onChange={(v) => save({ awayRecap: v })} label="awayRecap" /></Row>
      <Row note title={k("cueRules")} />
    </Group>
  );
}

/** Tên hiển thị và ẩn dự án (dữ liệu của phiên Claude/Codex nên nằm cùng mục Agent). Chưa có dự án thì không vẽ gì. */
function projectsGroup(p: SettingsTabProps, k: K): ReactNode {
  const { s, d, set, vi } = p.ctx;
  const projects = d.projects ?? [];
  if (!projects.length) return null;
  return (
    <Group title={k("projNames")}>
      {projects.map((dir) => (
        <Row key={dir} title={dir} tip={dir}>
          <div className="inline">
            <TextIn v={s.projectNames[dir] ?? ""} placeholder={vi ? "Tên hiển thị" : "Display name"} label={`${vi ? "Tên hiển thị" : "Display name"}: ${dir}`} onCommit={(v) => void set({ projectNames: { ...s.projectNames, [dir]: v } })} />
            <span className="muted hide-lbl">{vi ? "Ẩn" : "Hide"}</span><Toggle on={s.hiddenProjects.includes(dir)} onChange={(v) => void set({ hiddenProjects: v ? [...s.hiddenProjects, dir] : s.hiddenProjects.filter((x) => x !== dir) })} label={`${vi ? "Ẩn" : "Hide"}: ${dir}`} />
          </div>
        </Row>
      ))}
    </Group>
  );
}

function AgentsSettingsPage(p: SettingsTabProps) {
  const { settings, lang, t, setFeature, setMsg, ctx } = p;
  const a = useMemo(() => mergeAgents(settings.features?.agents), [settings.features?.agents]);
  const save: Save = (patch) => { void setFeature("agents", patch).catch(() => setMsg(t("agents.saveFail" as Key))); };
  const k: K = (x) => t(`agents.${x}` as Key);
  const setOwn = (id: AgentId, on: boolean) => save({ adapters: { ...a.adapters, [id]: on } });
  return (
    <>
      {sec("chung", k("secGeneral"))}
      {ApproveOnIsland(ctx)}
      <PermSettings lang={lang} settings={settings} setFeature={setFeature} setMsg={setMsg} saveFailMessage={k("saveFail")} />
      {rulesGroup(a, k, save)}
      {insightGroup(a, k, save)}
      {sessionsGroup(p, a, k, save)}
      {soundGroup(p, k)}
      {projectsGroup(p, k)}

      {sec("claude", k("secClaude"))}
      {HookClaude(ctx)}

      {sec("codex", k("secCodex"))}
      <CodexSettings {...p} />

      {sec("khac", k("secOthers"))}
      <AdaptersSection lang={lang} hide={OWN_SECTION} enabled={a.adapters} onToggle={setOwn} />

      {sec("tu-xa", k("secRemote"))}
      <RemoteSection lang={lang} settings={a.remote} save={(patch) => save({ remote: { ...a.remote, ...patch } })} />
      <PhoneSection vi={lang === "vi"} enabled={!!settings.approveFromIsland} settings={settings.features?.pairing as Partial<PairingSettings> | undefined} onSettings={(patch) => setFeature("pairing", patch)} />
    </>
  );
}

/**
 * Chỉ mục tìm kiếm từng hàng: cùng hàm dựng nhóm với trang thật (CÙNG tiêu đề, CÙNG thứ tự). Các khối có trạng thái riêng
 * (PermSettings, AdaptersSection, RemoteSection, PhoneSection) không đi vào chỉ mục; trang vẫn tìm được ở mức trang qua PAGE_KEYWORDS.
 */
function agentsIndex(p: SettingsTabProps): ReactNode {
  const a = mergeAgents(p.settings.features?.agents);
  const k: K = (x) => p.t(`agents.${x}` as Key);
  const noop: Save = () => undefined;
  return (
    <>
      {ApproveOnIsland(p.ctx)}
      {rulesGroup(a, k, noop)}
      {insightGroup(a, k, noop)}
      {sessionsGroup(p, a, k, noop)}
      {soundGroup(p, k)}
      {HookClaude(p.ctx)}
      {codexIndex(p.t)}
    </>
  );
}

export const tab: SettingsTabDef = { id: "agents", label: "agents.page" as Key, icon: "agent", c1: "#5b8cff", c2: "#8a5bff", Component: AgentsSettingsPage, index: agentsIndex };
