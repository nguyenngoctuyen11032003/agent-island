import { useId, useState } from "react";
import { Icon } from "../icons";
import type { AlwaysChoice } from "../../core/agent-types";
import type { PermissionView } from "../../core/types";
import { dangerCategories, categoryKey, EXPIRIES, EXPIRY_KEY, isBroad, normalizeChoice, SCOPE_KEY, SCOPE_KINDS } from "./model";
import { useTq, type Tq } from "./i18n";

/** Tên hiển thị của agent (tên riêng, không dịch). */
export const AGENT_NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", cursor: "Cursor", copilot: "Copilot", opencode: "OpenCode", aider: "Aider" };

/** Lý do nguy hiểm từ phân loại chi tiết (nhóm → nhãn i18n) kèm cảnh báo rõ. Không có nhóm: nói thẳng là chưa rõ nhóm. */
export function DangerReasonsView({ perm, t }: { perm: PermissionView; t: Tq }) {
  if (!perm.danger) return null;
  const cats = dangerCategories(perm);
  return (
    <div className="pq-danger" role="group" aria-label={t("dangerTitle")}>
      <div className="pq-danger-head"><Icon name="warn" size={14} /> {t("dangerTitle")}</div>
      {cats.length > 0 ? (
        <>
          <div className="pq-why">{t("dangerWhy")}</div>
          <ul className="pq-cats">{cats.map((c) => <li key={c} data-cat={c}>{t(categoryKey(c)!)}</li>)}</ul>
        </>
      ) : <div className="pq-why">{t("dangerGeneric")}</div>}
      <div className="pq-warn">{t("dangerWarn")}</div>
    </div>
  );
}
export function DangerReasons({ perm }: { perm: PermissionView }) {
  const { t } = useTq();
  return <DangerReasonsView perm={perm} t={t} />;
}

/** Nhãn agent và môi trường (WSL/SSH/container) của yêu cầu. */
export function PermMetaView({ perm, t }: { perm: PermissionView; t: Tq }) {
  const agent = perm.agent ? AGENT_NAMES[perm.agent] ?? perm.agent : null;
  // Yêu cầu từ một subagent (hook PermissionRequest mang agent_id/agent_type): gắn nhãn "Agent con: X" để biết ai xin.
  const sub = perm.agentId ? (perm.agentType || perm.agentId.slice(0, 8)) : null;
  if (!agent && !perm.envLabel && !sub) return null;
  return (
    <div className="pq-meta">
      {agent && <span className="pq-tag" aria-label={t("agentLabel", { name: agent })}>{agent}</span>}
      {sub && <span className="pq-tag pq-tag-sub" aria-label={t("subTagAria", { name: sub })}>{t("subTag", { name: sub })}</span>}
      {perm.envLabel && <span className="pq-tag pq-tag-env" aria-label={t("envLabel", { name: perm.envLabel })}>{perm.envLabel}</span>}
    </div>
  );
}
export function PermMeta({ perm }: { perm: PermissionView }) {
  const { t } = useTq();
  return <PermMetaView perm={perm} t={t} />;
}

/** Thông báo "đã trả lời ở nơi khác / hết hạn". */
export function GoneNote({ t, kind = "gone" }: { t: Tq; kind?: "gone" | "fail" }) {
  return <div className="pq-gone" role="status">{t(kind === "gone" ? "gone" : "decideFail")}</div>;
}

export interface AlwaysPickerViewProps {
  t: Tq;
  tool: string;
  open: boolean;
  choice: AlwaysChoice;
  onToggle(): void;
  onChange(c: AlwaysChoice): void;
  onConfirm(): void;
  disabled?: boolean;
}

/** Bộ chọn "Luôn cho phép": phạm vi (RuleScopeKind) + hạn (RuleExpiry). Mặc định hẹp nhất; phạm vi rộng có cảnh báo. */
export function AlwaysPickerView({ t, tool, open, choice, onToggle, onChange, onConfirm, disabled }: AlwaysPickerViewProps) {
  const uid = useId();
  const scopeName = `${uid}-scope`, expName = `${uid}-exp`;
  return (
    <>
      <button type="button" className="btn pq-always-btn" aria-expanded={open} aria-controls={`${uid}-panel`} aria-label={t("alwaysAria")} disabled={disabled}
        onClick={(e) => { e.stopPropagation(); onToggle(); }}>{t("always")}</button>
      {open && (
        <div id={`${uid}-panel`} className="pq-always" role="group" aria-label={t("alwaysTitle")} onClick={(e) => e.stopPropagation()}>
          <fieldset className="pq-fs">
            <legend>{t("alwaysScope")}</legend>
            {SCOPE_KINDS.map((s) => (
              <label key={s} className="pq-opt"><input type="radio" name={scopeName} checked={choice.scope === s} onChange={() => onChange({ ...choice, scope: s })} />{t(SCOPE_KEY[s], { tool })}</label>
            ))}
          </fieldset>
          <fieldset className="pq-fs">
            <legend>{t("alwaysExpiry")}</legend>
            {EXPIRIES.map((x) => (
              <label key={x} className="pq-opt"><input type="radio" name={expName} checked={choice.expiry === x} onChange={() => onChange({ ...choice, expiry: x })} />{t(EXPIRY_KEY[x])}</label>
            ))}
          </fieldset>
          {isBroad(choice) && <div className="pq-broad" role="note">{t("alwaysBroadWarn")}</div>}
          <div className="pq-row">
            <button type="button" className="btn allow" disabled={disabled} onClick={(e) => { e.stopPropagation(); onConfirm(); }}>{t("alwaysCreate")}</button>
            <button type="button" className="btn" onClick={(e) => { e.stopPropagation(); onToggle(); }}>{t("alwaysCancel")}</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Bản có trạng thái: mặc định phạm vi/hạn lấy từ cài đặt (defaults), người dùng đổi tại chỗ. */
export function AlwaysPicker({ tool, defaults, disabled, onConfirm }: { tool: string; defaults?: Partial<AlwaysChoice>; disabled?: boolean; onConfirm(c: AlwaysChoice): void }) {
  const { t } = useTq();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<AlwaysChoice>(() => normalizeChoice(defaults));
  return <AlwaysPickerView t={t} tool={tool} open={open} choice={choice} disabled={disabled} onToggle={() => setOpen((o) => !o)} onChange={setChoice} onConfirm={() => { setOpen(false); onConfirm(choice); }} />;
}
