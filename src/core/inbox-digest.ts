/**
 * Bản tóm tắt "Bạn đã bỏ lỡ" (Prompt 6.5; InboxDigest trong inbox-ipc.ts). Thuần, xác định, không phụ thuộc thứ tự đầu vào.
 * Chỉ gồm item verdict "hold" (bị giữ vì hồ sơ yên lặng) trong [since, until], còn state new/seen, chưa vào bản tóm tắt trước
 * (`already`). Gom theo (nguồn logic, người gửi); tin nhạy cảm gom riêng theo nguồn với nhãn "Tin từ <app>", không lộ tên.
 */
import type { Priority } from "./activity";
import type { InboxDigest } from "./inbox-ipc";
import type { ItemState, Sensitivity, Verdict } from "./inbox-types";
import { sensitiveGroupLabel, localSourceLabel, type Lang } from "./inbox-labels";
import { sourceLabel } from "./inbox-normalize";

export interface DigestItem {
  id: string;
  logicalSource: string;
  senderKey?: string;
  senderName?: string;
  priority: Priority;
  receivedAt: number;
  verdict: Verdict;
  state: ItemState;
  sensitivity: Sensitivity;
  /** Tên thật của app (chỉ để hiển thị), dùng khi cả nhóm cùng một tên. */
  appName?: string;
}
export interface DigestOptions {
  since: number;
  until: number;
  /** Id đã nằm trong bản tóm tắt trước (để không đếm hai lần giữa các đợt). Người gọi thêm itemIds của kết quả vào đây. */
  already?: ReadonlySet<string>;
  /** Ngôn ngữ nhãn nhóm (mặc định vi, giữ hành vi cũ). */
  lang?: Lang;
}

const byUrgency = (a: DigestItem, b: DigestItem) => b.priority - a.priority || b.receivedAt - a.receivedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function buildDigest(items: readonly DigestItem[], o: DigestOptions): InboxDigest {
  const picked = new Map<string, DigestItem>();
  for (const it of items) {
    if (picked.has(it.id) || o.already?.has(it.id)) continue;
    if (it.verdict !== "hold" || (it.state !== "new" && it.state !== "seen")) continue;
    if (it.receivedAt < o.since || it.receivedAt > o.until) continue;
    picked.set(it.id, it);
  }
  const groups = new Map<string, DigestItem[]>();
  for (const it of picked.values()) {
    const sensitive = it.sensitivity !== "none";
    const key = `${it.logicalSource}|${sensitive ? "sensitive" : `s:${it.senderKey ?? "-"}`}`;
    const g = groups.get(key);
    if (g) g.push(it); else groups.set(key, [it]);
  }
  const out = [...groups].map(([key, list]) => {
    list.sort(byUrgency);
    const first = list[0]!;
    const lang = o.lang ?? "vi";
    const app = list.every((x) => x.appName === first.appName) ? first.appName : undefined;
    const src = app ?? localSourceLabel(first.logicalSource, sourceLabel(first.logicalSource), lang);
    const sensitive = key.endsWith("|sensitive");
    const named = list.find((x) => x.senderName?.trim());
    return {
      key, label: sensitive ? sensitiveGroupLabel(src, lang) : named?.senderName?.trim() ?? src, count: list.length, topPriority: first.priority as number,
      sourceLabel: src, itemIds: list.map((x) => x.id), latest: Math.max(...list.map((x) => x.receivedAt)),
    };
  });
  out.sort((a, b) => b.topPriority - a.topPriority || b.count - a.count || b.latest - a.latest || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { since: o.since, total: picked.size, groups: out.map(({ latest: _l, ...g }) => g) };
}
