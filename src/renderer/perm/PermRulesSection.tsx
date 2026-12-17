import type { SafeListSettings } from "../../core/agent-types";
import type { PermApi } from "./api";
import { useApi, useReload, useRulesStore, useStore } from "./hooks";
import { usePt } from "./i18n";
import { RulesView } from "./RulesView";
import { SafeListView } from "./SafeListView";

export interface PermRulesSectionProps {
  /** Tiêm cầu IPC (mặc định window.island.perm). */
  api?: PermApi;
  /** settings.features.agents.safeList (đã gộp với mặc định: mergeSafeList). */
  safeList: SafeListSettings;
  /** Lưu cả nhóm safeList: setFeature("agents", { safeList }). */
  onSafeList(next: SafeListSettings): void;
  /** Đồng hồ (test). */
  now?: () => number;
}

/** Cài đặt › Agent: danh sách quy tắc "Luôn cho phép" + danh sách lệnh an toàn (mặc định tắt). */
export function PermRulesSection({ api, safeList, onSafeList, now = Date.now }: PermRulesSectionProps) {
  const { t } = usePt();
  const a = useApi(api);
  const store = useRulesStore(a);
  const s = useStore(store);
  useReload(store);
  return (
    <>
      <RulesView t={t} now={now()} status={s.status} rules={s.rules} busy={s.busy} notice={s.notice}
        onRevoke={(id) => void store.revoke(id)} onExpiry={(id, e) => void store.setExpiry(id, e)} onRemind={(id) => void store.remind(id)} onRetry={() => void store.load()} />
      <SafeListView t={t} value={safeList} onChange={onSafeList} />
    </>
  );
}
