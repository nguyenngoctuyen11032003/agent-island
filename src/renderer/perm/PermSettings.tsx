import { useMemo } from "react";
import type { SafeListSettings } from "../../core/agent-types";
import type { Lang } from "../i18n";
import type { PermApi } from "./api";
import { DecisionLogSection } from "./DecisionLogSection";
import { mergeLogSettings, mergeSafeList, type LogSettings } from "./model";
import { PermRulesSection } from "./PermRulesSection";

export interface PermSettingsProps {
  lang: Lang;
  /** Toàn bộ cài đặt (settings.features.agents được đọc ở đây). */
  settings: { features?: Record<string, Record<string, unknown> | undefined> };
  /** SettingsTabProps.setFeature. Mỗi lần gửi CẢ nhóm (safeList hoặc decisionLog). */
  setFeature(ns: string, patch: Record<string, unknown>): Promise<void>;
  /** Hiện thông báo lỗi lưu (SettingsTabProps.setMsg). */
  setMsg(m: string): void;
  /** Chuỗi báo lỗi lưu (đã dịch). */
  saveFailMessage: string;
  api?: PermApi;
}

/** Ghép sẵn hai phần cho Cài đặt › Agent: người tích hợp chỉ cần `<PermSettings … />`. */
export function PermSettings({ settings, setFeature, setMsg, saveFailMessage, api }: PermSettingsProps) {
  const raw = settings.features?.agents;
  const safe = useMemo(() => mergeSafeList(raw?.safeList), [raw?.safeList]);
  const log = useMemo(() => mergeLogSettings(raw?.decisionLog), [raw?.decisionLog]);
  const save = (patch: Record<string, unknown>) => { void setFeature("agents", patch).catch(() => setMsg(saveFailMessage)); };
  return (
    <>
      <PermRulesSection api={api} safeList={safe} onSafeList={(next: SafeListSettings) => save({ safeList: next })} />
      <DecisionLogSection api={api} settings={log} onSettings={(next: LogSettings) => save({ decisionLog: next })} />
    </>
  );
}
