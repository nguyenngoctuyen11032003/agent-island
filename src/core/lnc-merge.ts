/**
 * Launcher (M8, 12.1): gộp kết quả của nhiều nguồn thành các nhóm, TỔNG ≤ LAUNCHER_MAX_ROWS dòng. Thuần.
 *
 * Quy tắc: nhóm tắt trong `settings.sources` bị bỏ; trong mỗi nhóm dòng điểm cao đứng trước; mỗi nhóm có trần riêng;
 * nhóm đuôi (agent, web: dòng "tìm trên web") luôn được giữ chỗ để không bị nhóm trên chiếm hết; thứ tự hiển thị cố định
 * (kết quả "trả lời ngay" như tính toán/đổi đơn vị/giờ ở trên, rồi ứng dụng/lệnh, rồi dữ liệu, tệp, cuối cùng agent/web).
 */
import { LAUNCHER_GROUPS, LAUNCHER_MAX_ROWS, type LauncherGroup, type LauncherGroupId, type LauncherRow } from "./m8-types";

export const GROUP_ORDER: readonly LauncherGroupId[] = ["calc", "units", "zones", "timer", "draft", "commands", "apps", "tasks", "calendar", "inbox", "notes", "clipboard", "files", "agent", "web"];

/** Trần số dòng mỗi nhóm (mặc định 3). */
export const GROUP_CAP: Partial<Record<LauncherGroupId, number>> = { calc: 2, units: 1, zones: 4, timer: 1, draft: 1, commands: 4, apps: 4, files: 4, agent: 1, web: 1 };
const TAIL: readonly LauncherGroupId[] = ["agent", "web"];

export const GROUP_LABEL: Record<LauncherGroupId, { vi: string; en: string }> = {
  apps: { vi: "Ứng dụng", en: "Applications" },
  files: { vi: "Tệp", en: "Files" },
  commands: { vi: "Lệnh", en: "Commands" },
  inbox: { vi: "Hộp thư", en: "Inbox" },
  calendar: { vi: "Lịch", en: "Calendar" },
  notes: { vi: "Ghi chú", en: "Notes" },
  clipboard: { vi: "Clipboard", en: "Clipboard" },
  tasks: { vi: "Việc cần làm", en: "Tasks" },
  calc: { vi: "Tính toán", en: "Calculator" },
  units: { vi: "Đổi đơn vị", en: "Units" },
  zones: { vi: "Giờ các nơi", en: "World clock" },
  web: { vi: "Web", en: "Web" },
  agent: { vi: "Agent", en: "Agent" },
  timer: { vi: "Hẹn giờ", en: "Timer" },
  draft: { vi: "Soạn nháp", en: "Draft" },
};

export const groupLabel = (id: LauncherGroupId, vi: boolean): string => GROUP_LABEL[id][vi ? "vi" : "en"];

export interface Scored { group: LauncherGroupId; score: number }

/** Chọn tối đa `max` ứng viên theo luật trên; kết quả ĐÃ sắp theo thứ tự hiển thị (nhóm theo GROUP_ORDER, trong nhóm điểm giảm dần). */
export function pickRows<T extends Scored>(cands: readonly T[], sources: Partial<Record<LauncherGroupId, boolean>>, max: number = LAUNCHER_MAX_ROWS): T[] {
  const by = new Map<LauncherGroupId, T[]>();
  for (const c of cands) {
    if (sources[c.group] === false) continue;
    const l = by.get(c.group) ?? [];
    l.push(c);
    by.set(c.group, l);
  }
  for (const l of by.values()) l.sort((a, b) => b.score - a.score); // sort ổn định: bằng điểm giữ thứ tự nguồn đưa vào
  const cap = (g: LauncherGroupId) => GROUP_CAP[g] ?? 3;
  const taken = new Map<LauncherGroupId, number>();
  let budget = max;
  const take = (g: LauncherGroupId, upTo: number) => {
    const have = by.get(g)?.length ?? 0, cur = taken.get(g) ?? 0;
    const n = Math.max(0, Math.min(upTo, have, cap(g)) - cur);
    const k = Math.min(n, budget);
    if (k > 0) { taken.set(g, cur + k); budget -= k; }
  };
  for (const g of TAIL) take(g, cap(g)); // giữ chỗ
  const head = GROUP_ORDER.filter((g) => !TAIL.includes(g));
  for (const g of head) take(g, 2);
  for (const g of head) take(g, cap(g));
  const out: T[] = [];
  for (const g of GROUP_ORDER) out.push(...(by.get(g) ?? []).slice(0, taken.get(g) ?? 0));
  return out;
}

/** Gom danh sách đã chọn (đã đúng thứ tự) thành nhóm; `toRow` tạo dòng từ ứng viên. */
export function toGroups<T extends Scored>(picked: readonly T[], vi: boolean, toRow: (c: T) => LauncherRow): LauncherGroup[] {
  const groups: LauncherGroup[] = [];
  for (const c of picked) {
    let g = groups[groups.length - 1];
    if (!g || g.id !== c.group) { g = { id: c.group, label: groupLabel(c.group, vi), rows: [] }; groups.push(g); }
    g.rows.push(toRow(c));
  }
  return groups;
}

export const totalRows = (groups: readonly LauncherGroup[]): number => groups.reduce((n, g) => n + g.rows.length, 0);
export const isGroupId = (v: unknown): v is LauncherGroupId => typeof v === "string" && (LAUNCHER_GROUPS as readonly string[]).includes(v);
