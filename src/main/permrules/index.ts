/** Dịch vụ quy tắc quyền M6 (thuần, không electron). Người tích hợp dựng bằng `createPermServices`. */
import type { SafeListSettings } from "../../core/agent-types";
import { createDecisionLog, type DecisionLog, type DecisionLogOptions } from "./decision-log";
import { createPermEngine, type PermEngine } from "./engine";
import { createRuleStore, type RuleStore } from "./rule-store";
import type { PermFs } from "./fs";

export * from "./decision-log";
export * from "./engine";
export * from "./fs";
export * from "./rule-store";

export interface PermServicesOptions {
  /** Thư mục dữ liệu của app (DATA_DIR): rules.json và decisions*.ndjson nằm ở đây. */
  dir: string;
  now: () => number;
  safeList: () => SafeListSettings;
  /** Công tắc tổng của tự duyệt. */
  enabled: () => boolean;
  logEnabled: DecisionLogOptions["enabled"];
  logKeepDays: DecisionLogOptions["keepDays"];
  home?: () => string | undefined;
  live?: () => Iterable<string> | undefined;
  fs?: PermFs;
}

export interface PermServices { rules: RuleStore; log: DecisionLog; engine: PermEngine }

/** Dựng kho quy tắc + nhật ký + engine với đường dẫn chuẩn: `<dir>/perm-rules.json`, `<dir>/perm-log/decisions.ndjson`. */
export function createPermServices(o: PermServicesOptions): PermServices {
  const sep = o.dir.includes("\\") && !o.dir.includes("/") ? "\\" : "/";
  const base = o.dir.replace(/[\\/]+$/, "");
  const rules = createRuleStore({ file: `${base}${sep}perm-rules.json`, now: o.now, fs: o.fs });
  const log = createDecisionLog({ dir: `${base}${sep}perm-log`, keepDays: o.logKeepDays, enabled: o.logEnabled, now: o.now, fs: o.fs });
  const engine = createPermEngine({ rules, log, safeList: o.safeList, enabled: o.enabled, now: o.now, home: o.home, live: o.live });
  return { rules, log, engine };
}
