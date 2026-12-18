import { useEffect, useState, type ReactNode } from "react";
import { AGENT_DEFAULTS, AGENT_LEVELS, AGENT_LIMIT_BOUNDS, type AgentLevel, type AgentModeSettings } from "../../core/agent-mode";
import { CLAUDE_EFFORT_LEVELS } from "../../core/agent-mode-args";
import { sec } from "../settings-tabs/sec";
import type { SettingsCtx } from "../settings-tabs/ctx";
import { Group, Num, Row, TextIn, Toggle } from "../settings-ui";
import { makeWt, type Wt, type WtKey } from "./work-i18n";

/**
 * Nhóm cài đặt "Chế độ làm việc" (trang Trợ lý). Mặc định TẮT. Đọc/ghi `settings.features.work` (mảnh "work", gộp nông theo ns
 * → mọi lần lưu `api` gửi nguyên đối tượng api). Hàm thường (không hook) để bộ tìm kiếm cài đặt đọc được cây Row; phần có hook là thành phần lá.
 */
export function WorkSettings(c: SettingsCtx): ReactNode {
  const t = makeWt(c.L);
  const w = { ...AGENT_DEFAULTS, ...((c.s.features?.work ?? {}) as Partial<AgentModeSettings>), api: { ...AGENT_DEFAULTS.api, ...(((c.s.features?.work ?? {}) as Partial<AgentModeSettings>).api ?? {}) } } as AgentModeSettings;
  const save = (patch: Partial<AgentModeSettings>) => c.set({ features: { work: patch } } as never);
  const saveApi = (patch: Partial<AgentModeSettings["api"]>) => save({ api: { ...w.api, ...patch } });
  const B = AGENT_LIMIT_BOUNDS;
  const levelName: Record<AgentLevel, WtKey> = { ask: "lvAsk", edits: "lvEdits", full: "lvFull" };
  return (
    <>
      {sec("work", t("sGroup"))}
      <Group title={t("sGroup")}>
        <Row title={t("sEnable")} desc={t("sEnableD")}><Toggle on={w.enabled} onChange={(v) => void save({ enabled: v })} label={t("sEnable")} /></Row>
        <Row title={t("sLevel")} desc={t(w.level === "ask" ? "lvAskD" : w.level === "edits" ? "lvEditsD" : "lvFullD")} stack>
          <Seg label={t("sLevel")} value={w.level} options={AGENT_LEVELS.map((l) => ({ id: l, label: t(levelName[l]) }))} onPick={(l) => void save({ level: l })} />
        </Row>
        <Row title={t("sProvider")} desc={t("sProvD")} stack>
          <Seg label={t("sProvider")} value={w.provider} options={[{ id: "auto", label: t("sProvAuto") }, { id: "claude", label: t("sProvClaude") }, { id: "codex", label: t("sProvCodex") }]} onPick={(p) => void save({ provider: p })} />
        </Row>
        <Row title={t("sModel")} desc={t("sModelD")}><TextIn v={w.model} placeholder="opus" label={t("sModel")} onCommit={(v) => void save({ model: v })} /></Row>
        <Row title={t("sEffort")} stack>
          <Seg label={t("sEffort")} value={w.effort} options={[{ id: "", label: t("sEffortAuto") }, ...CLAUDE_EFFORT_LEVELS.map((e) => ({ id: e as string, label: e }))]} onPick={(e) => void save({ effort: e })} />
        </Row>
        <Row title={t("sMinutes")} desc={t("sLimitsD")}><Num v={w.maxMinutes} min={B.maxMinutes.min} max={B.maxMinutes.max} set={(n) => void save({ maxMinutes: n })} /></Row>
        <Row title={t("sSteps")}><Num v={w.maxSteps} min={B.maxSteps.min} max={B.maxSteps.max} set={(n) => void save({ maxSteps: n })} /></Row>
        <Row title={t("sShots")}><Num v={w.maxScreenshots} min={B.maxScreenshots.min} max={B.maxScreenshots.max} set={(n) => void save({ maxScreenshots: n })} /></Row>
        <Row title={t("sApproval")} desc={t("sApprovalD")}><Num v={w.approvalSec} min={B.approvalSec.min} max={B.approvalSec.max} set={(n) => void save({ approvalSec: n })} /></Row>
        <Row title={t("sUserCfg")} desc={t("sUserCfgD")}><Toggle on={w.userConfig} onChange={(v) => void save({ userConfig: v })} label={t("sUserCfg")} /></Row>
        <Row title={t("sUserMcp")} desc={t("sUserMcpD")}><Toggle on={w.userMcp} onChange={(v) => void save({ userMcp: v })} label={t("sUserMcp")} /></Row>
        <Row title={t("sCuNote")} note />
      </Group>
      <Group title={t("sApi")}>
        <Row title={t("sApi")} desc={t("sApiD")} stack>
          <ApiBlock t={t} w={w} hasKey={c.d.hasApiKey} saveApi={(p) => void saveApi(p)} />
        </Row>
      </Group>
    </>
  );
}

/** Nhóm nút chọn một giá trị (cùng kiểu `.seg` của trang Cài đặt). */
function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onPick(v: T): void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id || "default"} type="button" className={o.id === value ? "on" : ""} aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** Khóa API (tính phí): chỉ bật được sau khi xác nhận một lần; cần đã lưu khóa API ở phần Kết nối. */
function ApiBlock({ t, w, hasKey, saveApi }: { t: Wt; w: AgentModeSettings; hasKey: boolean; saveApi(p: Partial<AgentModeSettings["api"]>): void }) {
  const [pending, setPending] = useState(false);
  useEffect(() => { if (w.api.acknowledged) setPending(false); }, [w.api.acknowledged]);
  const a = w.api;
  return (
    <div className="wk-set-api">
      <div className="wk-set-warn" role="note">{t("sApiD")}</div>
      {!hasKey && <div className="sd" role="status">{t("sApiNeedKey")}</div>}
      {!a.acknowledged ? (
        <label className="wk-check">
          <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />
          <span className="wk-check-t">{t("sApiAck")}</span>
        </label>
      ) : null}
      {!a.acknowledged && <button type="button" className="aix-mini" disabled={!pending} onClick={() => saveApi({ acknowledged: true })}>{t("sApiAckDo")}</button>}
      {a.acknowledged && (
        <>
          <div className="wk-set-line"><span>{t("sApi")}</span><Toggle on={a.enabled && hasKey} disabled={!hasKey} onChange={(v) => saveApi({ enabled: v })} label={t("sApi")} /></div>
          <div className="wk-set-line"><span>{t("sApiModel")}</span><TextIn v={a.model} label={t("sApiModel")} onCommit={(v) => saveApi({ model: v || AGENT_DEFAULTS.api.model })} /></div>
          <div className="wk-set-line"><span>{t("sApiTokens")}</span><Num v={a.maxTokens} min={20000} max={4000000} set={(n) => saveApi({ maxTokens: n })} label={t("sApiTokens")} /></div>
          <div className="wk-set-line"><span>{t("sApiCost")}</span><Num v={a.maxCostUsd} min={1} max={50} set={(n) => saveApi({ maxCostUsd: n })} label={t("sApiCost")} /></div>
        </>
      )}
    </div>
  );
}
