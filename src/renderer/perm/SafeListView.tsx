import { useState } from "react";
import { DEFAULT_SAFE_COMMANDS, type SafeListSettings } from "../../core/agent-types";
import { Icon } from "../icons";
import { Group, Row, Toggle } from "../settings-ui";
import type { Tp } from "./i18n";
import { effectiveList, validateSafeEntry } from "./model";
import { isRealKey } from "../i18n/ime";

export interface SafeListViewProps {
  t: Tp;
  value: SafeListSettings;
  /** Lưu cả nhóm safeList (main gộp nông theo namespace). */
  onChange(next: SafeListSettings): void;
}

/** Ô thêm lệnh: kiểm tra trước khi thêm, báo lỗi bằng chữ (không chỉ màu), Enter để thêm. */
export function AddCommandForm({ t, existing, onAdd }: { t: Tp; existing: readonly string[]; onAdd(cmd: string): void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    const r = validateSafeEntry(text, existing);
    if (!r.ok) { setErr(t(r.error, { n: existing.length })); return; }
    setErr(null); setText(""); onAdd(r.value);
  };
  return (
    <div className="perm-add">
      <input className="perm-input" value={text} maxLength={120} placeholder={t("safeAddPlaceholder")} aria-label={t("safeAddLabel")} aria-invalid={err ? true : undefined} aria-describedby={err ? "perm-add-err" : undefined}
        onChange={(e) => { setText(e.target.value); setErr(null); }} onKeyDown={(e) => { if (isRealKey(e)) { e.preventDefault(); submit(); } }} />
      <button type="button" className="perm-btn" disabled={!text.trim()} onClick={submit}>{t("safeAdd")}</button>
      {err && <p id="perm-add-err" className="perm-note perm-err" role="alert">{err}</p>}
    </div>
  );
}

/** Công tắc (MẶC ĐỊNH TẮT) + danh sách lệnh an toàn: hiện đủ danh sách đang có hiệu lực, thêm/bớt, dùng lại mặc định. */
export function SafeListView({ t, value, onChange }: SafeListViewProps) {
  const { list, isDefault } = effectiveList(value);
  return (
    <Group title={t("safeTitle")}>
      <Row title={t("safeToggle")} desc={t("safeToggleDesc")}>
        <Toggle on={value.enabled} onChange={(v) => onChange({ ...value, enabled: v })} label={t("safeToggle")} />
      </Row>
      <div className="perm-body">
        <h4 className="perm-h" id="perm-safe-h">{t("safeListLabel")}</h4>
        {isDefault && <p className="perm-note">{t("safeDefault")}</p>}
        <ul className="perm-chips" aria-labelledby="perm-safe-h">
          {list.map((c) => (
            <li key={c} className="perm-chip">
              <code>{c}</code>
              {!isDefault && <button type="button" className="perm-chip-x" aria-label={t("safeRemoveAria", { cmd: c })} title={t("safeRemove")} onClick={() => onChange({ ...value, commands: value.commands.filter((x) => x !== c) })}><Icon name="x" size={12} /></button>}
            </li>
          ))}
        </ul>
        {isDefault
          ? <button type="button" className="perm-btn" onClick={() => onChange({ ...value, commands: [...DEFAULT_SAFE_COMMANDS] })}>{t("safeCustomize")}</button>
          : <button type="button" className="perm-btn" onClick={() => onChange({ ...value, commands: [] })}>{t("safeResetDefault")}</button>}
        {!isDefault && <AddCommandForm t={t} existing={value.commands} onAdd={(cmd) => onChange({ ...value, commands: [...value.commands, cmd] })} />}
      </div>
    </Group>
  );
}
