import type { Activity, ArbiterResult } from "./activity";
import { TIMER_MODULES } from "./profile-policy";

/**
 * Bố cục NỘI DUNG của island thu gọn: viên chính (trái), bong bóng phụ (phải) và phần kèm theo. Hàm THUẦN, không đổi trọng tài:
 * DND / hồ sơ / âm báo giữ nguyên, đây chỉ là cách trình bày (bảng luật ở NOTES/island-views.md).
 *
 *  - Viên chính = cái đầu tiên có: việc khẩn (mức 4) > cuộc gọi > việc khác mức 3 (lời nhắc đến giờ) > đồng hồ
 *    > việc khác từ mức 2 và không thấp hơn "cần bạn" > agent cần bạn > nhạc > việc khác mức 1 (bản cập nhật, tin chờ) > agent chạy/xong.
 *  - Phụ = cái đầu tiên có, trừ cái đã làm chính: nhạc > đồng hồ > dấu agent (tối đa hai: cần bạn > đang chạy > đã xong) > việc khác.
 *  - Kèm viên chính: mọi dấu agent mà phụ không vẽ, chip hộp thư, "+k" cho việc không vẽ ở đâu.
 *  - Nhạc đang PHÁT luôn hiện, kể cả khi trọng tài đã lọc (DND, hồ sơ chỉ hiện đồng hồ, xếp hàng đợi); chỉ ẩn khi `mediaAllowed=false`.
 */

export type AgentMark = "needs" | "running" | "done";
export interface AgentMarkCounts { needs: number; running: number; done: number }
export type PillKind = "call" | "timer" | "other" | "needs" | "music" | "agents";
export type SatelliteKind = "music" | "timer" | "agents" | "other";

export interface PillSatellite {
  kind: SatelliteKind;
  /** Không có khi phụ là dấu agent (không phải hoạt động: bấm thì mở trang Agent, không đổi chỗ). */
  activity?: Activity;
  marks?: AgentMark[];
}

export interface PillComposition {
  /** Không có = trạng thái yên (vòng agent, hộp thư, vạch mờ) như cũ; không bao giờ tách. */
  headline?: Activity;
  kind?: PillKind;
  satellite?: PillSatellite;
  /** `agents`: dấu agent mà bong bóng phụ không vẽ; không dấu nào được rơi mất ("đã xong" còn đó khi có phiên khác đang chạy). */
  accessories: { agents: AgentMark[]; mail: boolean; more: number };
  showMoon: boolean;
  showProfile: boolean;
  /** Nhạc đang được vẽ (ở chính hoặc phụ): người vẽ gắn nút ⏯ ⏭ vào đó. */
  music: boolean;
  /** Nhạc lấy thẳng từ trình phát trong lúc hồ sơ che nội dung riêng: không hiện tên bài. */
  quietTitle: boolean;
}

export interface ComposeInput {
  arb: Pick<ArbiterResult, "primary" | "secondary" | "overflow"> & { queue?: readonly Activity[] };
  /** `snapshot.data.media` (trọng tài không lọc dữ liệu này). */
  media?: { status?: string; title?: string; artist?: string } | null;
  /** false: module nhạc tắt, hoặc hồ sơ ẩn island (trình chiếu, xem phim, ngủ, vắng mặt). */
  mediaAllowed?: boolean;
  /** Vừa tạm dừng bằng nút trong lúc chuột còn trên island: giữ nhạc đúng chỗ cũ. */
  holdMedia?: boolean;
  hidePrivate?: boolean;
  marks?: AgentMarkCounts;
  unread?: number;
  dnd?: boolean;
}

const idOf = (a: Activity) => `${a.moduleId}\u0000${a.key}`;
const isAgent = (a: Activity) => a.moduleId === "agents";
const isMusic = (a: Activity) => a.moduleId === "media";
const isCall = (a: Activity) => a.moduleId === "calls";
const isTimer = (a: Activity) => TIMER_MODULES.has(a.moduleId) && a.key !== "end";
const isNeeds = (a: Activity) => isAgent(a) && /^(needs-you$|wait:|ask:)/.test(a.key);
const urgent = (a: Activity) => a.priority >= 4;
const MARKS: AgentMark[] = ["needs", "running", "done"];

/** Dấu agent mà chính viên chính đã nói hộ. */
function spoken(a: Activity | undefined): AgentMark | undefined {
  if (!a || !isAgent(a)) return undefined;
  return isNeeds(a) ? "needs" : a.key.startsWith("done:") ? "done" : "running";
}

function kindOf(a: Activity): PillKind {
  if (isCall(a)) return "call";
  if (isTimer(a)) return "timer";
  if (isMusic(a)) return "music";
  if (isNeeds(a)) return "needs";
  return isAgent(a) ? "agents" : "other";
}

/** Số cho ba dấu agent: theo bảng phiên, không có thì theo roster. */
export function agentMarks(board?: { counts: { needs: number; running: number; unseen: number } }, roster?: { totals: { needsYou: number; running: number; done: number } }): AgentMarkCounts {
  if (board) return { needs: board.counts.needs, running: board.counts.running, done: board.counts.unseen };
  return { needs: roster?.totals.needsYou ?? 0, running: roster?.totals.running ?? 0, done: roster?.totals.done ?? 0 };
}

export function composePill(input: ComposeInput): PillComposition {
  const { arb, media } = input;
  const seen = new Set<string>();
  const pool: Activity[] = [];
  for (const a of [arb.primary, arb.secondary, ...(arb.queue ?? [])]) {
    if (a && !seen.has(idOf(a))) { seen.add(idOf(a)); pool.push(a); }
  }

  // Nhạc: trọng tài đã cho hiện thì dùng đúng hoạt động đó; bị lọc thì dựng lại từ trạng thái trình phát.
  let song = pool.find(isMusic);
  let quietTitle = false;
  const audible = !!media && (media.status === "Playing" || !!input.holdMedia);
  if (!song && audible && input.mediaAllowed !== false) {
    quietTitle = !!input.hidePrivate;
    song = { moduleId: "media", key: "now", priority: 1, persistent: true, createdAt: 0, summary: { icon: "music", text: quietTitle ? "" : media!.title ?? "", ...(media!.artist && !quietTitle ? { sub: media!.artist } : {}), tone: "info" } };
  }

  const call = pool.find(isCall), timer = pool.find(isTimer);
  const other = pool.filter((a) => !isAgent(a) && !isMusic(a) && !isCall(a) && !isTimer(a));
  // Mức ưu tiên đi trước loại: lời nhắc đến giờ (mức 3) không bị đồng hồ che; thông báo thường trực mức 1 không giành chỗ của "cần bạn" hay bài hát.
  const needs = pool.find(isNeeds);
  const headline = pool.find(urgent) ?? call ?? other.find((a) => a.priority >= 3) ?? timer ?? other.find((a) => a.priority >= (needs?.priority ?? 2)) ?? needs ?? song ?? other[0] ?? pool.find(isAgent);
  const unread = (input.unread ?? 0) > 0;
  const kind = headline ? kindOf(headline) : undefined;
  const focus = kind === "timer" && (headline!.data as { mode?: unknown } | undefined)?.mode === "focus";
  const showMoon = !!input.dnd && kind !== "call" && !focus;
  const showProfile = kind !== "call" && kind !== "timer";
  if (!headline) return { accessories: { agents: [], mail: unread, more: 0 }, showMoon, showProfile, music: false, quietTitle: false };

  const counts = input.marks ?? { needs: 0, running: 0, done: 0 };
  const has: Record<AgentMark, boolean> = {
    needs: counts.needs > 0 || pool.some(isNeeds),
    running: counts.running > 0 || pool.some((a) => isAgent(a) && a.key === "running"),
    done: counts.done > 0,
  };
  const said = spoken(headline);
  const marks = MARKS.filter((m) => has[m] && m !== said);
  const nextOther = other.find((a) => a !== headline);

  const satellite: PillSatellite | undefined = song && song !== headline ? { kind: "music", activity: song }
    : timer && timer !== headline ? { kind: "timer", activity: timer }
    : marks.length ? { kind: "agents", marks: marks.slice(0, 2) }
    : nextOther ? { kind: "other", activity: nextOther }
    : undefined;

  const drawn = new Set([headline, satellite?.activity]);
  const undrawn = pool.filter((a) => !drawn.has(a) && !isAgent(a) && !isMusic(a)).length;
  // Phần trọng tài chỉ đếm chứ không gửi kèm (queue rỗng mà overflow > 0).
  const uncounted = Math.max(0, arb.overflow - (arb.queue?.length ?? 0));
  const agents = marks.filter((m) => !satellite?.marks?.includes(m));
  return {
    headline, kind: kind!, ...(satellite ? { satellite } : {}),
    accessories: { agents, mail: unread, more: undrawn + uncounted },
    showMoon, showProfile, music: !!song && (song === headline || satellite?.activity === song), quietTitle,
  };
}

/** Người dùng bấm bong bóng phụ: đổi chỗ chính/phụ. Dấu agent không phải hoạt động nên không đổi; không bao giờ hạ việc khẩn. */
export function swapPill(c: PillComposition): PillComposition {
  const next = c.satellite?.activity;
  if (!c.headline || !next || (urgent(c.headline) && !urgent(next))) return c;
  return { ...c, headline: next, kind: kindOf(next), satellite: { kind: kindOf(c.headline) === "timer" ? "timer" : kindOf(c.headline) === "music" ? "music" : "other", activity: c.headline } };
}

/** Hoạt động đại diện cho bong bóng dấu agent (BubblePair cần một hoạt động). */
export function marksActivity(marks: AgentMark[]): Activity {
  const tone = marks[0] === "needs" ? "wait" : marks[0] === "done" ? "done" : "run";
  return { moduleId: "agents", key: "marks", priority: 1, persistent: true, createdAt: 0, summary: { icon: "agent", text: "", tone } };
}

/** Cặp đưa cho `chooseView` quyết định tách hay không; null = không có gì để tách. Phụ không được vượt ưu tiên của chính (giữ thứ tự đã chọn). */
export function pillPair(c: PillComposition): { primary: Activity; secondary: Activity; overflow: 0; queue: Activity[] } | null {
  if (!c.headline || !c.satellite) return null;
  const s = c.satellite.activity ?? marksActivity(c.satellite.marks!);
  return { primary: c.headline, secondary: { ...s, priority: Math.min(s.priority, c.headline.priority) as Activity["priority"] }, overflow: 0, queue: [] };
}
