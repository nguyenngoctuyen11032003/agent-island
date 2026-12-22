import type { Activity } from "./activity";

/**
 * Gộp thông báo thoáng qua của NHIỀU phiên agent (mức 2: "hỏi bạn làm tiếp / lỗi" và "xong") thành MỘT thẻ có số đếm,
 * thay vì mỗi phiên một thẻ nối đuôi nhau (20 phiên xong cùng lúc = 20 thẻ). Thuần.
 *  - Chỉ gộp khi ≥ 2 thẻ cùng loại; "hỏi" và "xong" gộp riêng. Thông báo chờ mức 4 (có thẻ quyền riêng) và module khác không bị đụng.
 *  - Thẻ gộp mang `data.ackKeys` (mọi khóa "đã xem") để một cú nhấp đánh dấu đã đọc cả nhóm; `data.sessionId` = phiên cũ nhất (xử lý trước).
 */
type Kind = "ask" | "done";
const TEXT: Record<"vi" | "en", Record<Kind, (n: number) => string>> = {
  vi: { ask: (n) => `${n} phiên đang hỏi bạn`, done: (n) => `${n} phiên đã xong` },
  en: { ask: (n) => `${n} sessions asking you`, done: (n) => `${n} sessions finished` },
};
const kindOf = (a: Activity): Kind | undefined => (a.moduleId === "agents" && !a.persistent ? (/^ask:(?!multi$)/.test(a.key) ? "ask" : /^done:(?!multi$)/.test(a.key) ? "done" : undefined) : undefined);
const sid = (a: Activity) => (a.data as { sessionId?: unknown } | undefined)?.sessionId;
const ackKeyOf = (a: Activity) => (a.data as { ackKey?: unknown } | undefined)?.ackKey;

export function mergeSessionNotices(acts: readonly Activity[], lang: "vi" | "en"): Activity[] {
  const groups: Record<Kind, Activity[]> = { ask: [], done: [] };
  for (const a of acts) { const k = kindOf(a); if (k) groups[k].push(a); }
  const merged = new Set<Activity>();
  const made: Array<{ at: number; act: Activity; kind: Kind }> = [];
  for (const kind of ["ask", "done"] as const) {
    const g = [...groups[kind]].sort((a, b) => a.createdAt - b.createdAt || (a.key < b.key ? -1 : 1));
    if (g.length < 2) continue;
    g.forEach((a) => merged.add(a));
    const ids = g.map(sid).filter((x): x is string => typeof x === "string");
    const names = g.map((a) => a.summary.text);
    const newest = g[g.length - 1]!;
    const first = g[0]!;
    const expires = g.every((a) => a.expiresAt !== undefined) ? Math.max(...g.map((a) => a.expiresAt!)) : undefined;
    const act: Activity = {
      moduleId: "agents", key: `${kind}:multi`, priority: 2, persistent: false, createdAt: newest.createdAt, ...(expires !== undefined ? { expiresAt: expires } : {}),
      summary: { icon: first.summary.icon, text: TEXT[lang][kind](g.length), sub: names.slice(0, 3).join(" · ") + (names.length > 3 ? " …" : ""), ...(first.summary.tone ? { tone: first.summary.tone } : {}) },
      data: { ...(first.data as object), sessionId: ids[0], ackKey: ackKeyOf(first), count: g.length, sessions: ids, ackKeys: g.map(ackKeyOf).filter((x): x is string => typeof x === "string") },
    };
    made.push({ at: newest.createdAt, act, kind });
  }
  if (merged.size === 0) return [...acts];
  // Thẻ gộp thế chỗ thẻ đầu tiên của nhóm; các thẻ còn lại của nhóm bị gỡ.
  const out: Activity[] = [];
  const placed = new Set<Kind>();
  for (const a of acts) {
    if (!merged.has(a)) { out.push(a); continue; }
    const k = kindOf(a)!;
    if (!placed.has(k)) { placed.add(k); out.push(made.find((m) => m.kind === k)!.act); }
  }
  return out;
}
