import type { PermApi } from "./api";
import { useApi, useLogStore, useReload, useStore } from "./hooks";
import { usePt } from "./i18n";
import { LogView } from "./LogView";
import type { LogSettings } from "./model";

export interface DecisionLogSectionProps {
  api?: PermApi;
  /** settings.features.agents.decisionLog (đã gộp: mergeLogSettings). */
  settings: LogSettings;
  /** Lưu cả nhóm: setFeature("agents", { decisionLog }). */
  onSettings(next: LogSettings): void;
}

/** Cài đặt › Agent: nhật ký quyết định (bảng, lọc theo kết quả/agent, xuất JSON, xóa có xác nhận). */
export function DecisionLogSection({ api, settings, onSettings }: DecisionLogSectionProps) {
  const { t, lang } = usePt();
  const a = useApi(api);
  const store = useLogStore(a);
  const state = useStore(store);
  useReload(store);
  return <LogView t={t} lang={lang} state={state} settings={settings} onSettings={onSettings} onFilter={(f) => void store.setFilter(f)} onMore={() => void store.more()} onExport={() => void store.exportAll()} onClear={() => store.clear()} onRetry={() => void store.load()} />;
}
