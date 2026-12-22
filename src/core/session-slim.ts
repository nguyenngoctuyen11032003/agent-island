/**
 * Cắt gọn phiên trong ảnh chụp `state:get`/`state` (nợ Gói 11: phiên đã xong giữ 24 giờ ≈ 7,5 KB/phiên → ảnh chụp lớn tuyến tính,
 * 460 KB sau 25 phút soak, và cứ mỗi sự kiện lại tuần tự hóa + phân tích + dựng lại toàn bộ).
 *
 * Luật (thuần, không electron/fs):
 *  - Giao diện chỉ vẽ 60 mục cuối của `timeline` (Timeline.tsx: `reverse().slice(0, 60)`), nhưng chỉ MỘT phiên được mở chi tiết mỗi lúc.
 *    Phiên đang chạy chỉ gửi `SNAPSHOT_LIVE_TIMELINE_KEEP` mục cuối (đủ cho thẻ xin quyền: 3 bước gần nhất) và gắn `partial: true`;
 *    màn chi tiết lấy 60 mục qua `agentx:detail` và làm tươi khi phiên có sự kiện mới. Đo soak 20 phiên: 209 KB → còn lại phần nhỏ.
 *  - Phiên ĐÃ XONG (`ended`) hoặc ĐÃ ẨN: bỏ phần nặng (`timeline`, `subagents`, `stats.editedFiles`, `host`) và gắn `slim: true`.
 *    Danh sách agent/lịch sử chỉ cần tên, trạng thái, thời điểm, tiêu đề; chi tiết (dòng thời gian) tải theo yêu cầu qua `agentx:detail` → `detailView`.
 *  - Phiên đã xong chỉ gửi tối đa `maxEnded` phiên MỚI NHẤT (cộng các phiên được ghim); phiên đang chạy không bao giờ bị cắt.
 */
import type { SessionView } from "./types";

/** Số mục dòng thời gian giao diện thật sự vẽ (Timeline.tsx). */
export const SNAPSHOT_TIMELINE_KEEP = 60;
/** Số mục dòng thời gian của phiên ĐANG CHẠY trong ảnh chụp (Notice.tsx cần 3 bước gần nhất). */
export const SNAPSHOT_LIVE_TIMELINE_KEEP = 8;
/** Số phiên đã xong tối đa trong ảnh chụp (ngoài phiên ghim). */
export const SNAPSHOT_MAX_ENDED = 150;

export interface SlimOptions {
  maxEnded?: number;
  timelineKeep?: number;
  /** Phiên được ghim: không bị cắt khỏi danh sách đã xong. */
  pinned?: ReadonlySet<string> | readonly string[];
}

const tail = <T>(a: readonly T[], n: number): T[] => (a.length <= n ? (a as T[]) : a.slice(a.length - n));

/** Phiên cắt gọn: giữ mọi trường giao diện danh sách dùng, bỏ phần nặng. */
export function slimView(v: SessionView): SessionView {
  const { host: _host, ...rest } = v;
  const { editedFiles: _files, ...stats } = v.stats;
  return { ...rest, stats, timeline: [], subagents: [], slim: true };
}

/** Bản đầy đủ (60 mục cuối) của một phiên, cho màn chi tiết khi phiên trong ảnh chụp đã bị cắt gọn. */
export function detailView(v: SessionView, keep = SNAPSHOT_TIMELINE_KEEP): SessionView {
  const { slim: _slim, partial: _partial, ...rest } = v;
  return { ...rest, timeline: tail(v.timeline, keep) };
}

/** Phiên đang chạy: chỉ giữ phần đuôi dòng thời gian; `partial` báo màn chi tiết phải lấy bản đầy đủ. */
function trimLive(v: SessionView, keep: number): SessionView {
  if (v.timeline.length <= keep) return v;
  return { ...v, timeline: tail(v.timeline, keep), partial: true };
}

export function slimSessions(views: readonly SessionView[], o: SlimOptions = {}): SessionView[] {
  const keep = o.timelineKeep ?? SNAPSHOT_LIVE_TIMELINE_KEEP;
  const maxEnded = Math.max(0, o.maxEnded ?? SNAPSHOT_MAX_ENDED);
  const pinned = o.pinned instanceof Set ? o.pinned : new Set(o.pinned ?? []);
  const ended = views.filter((v) => v.state === "ended" && !pinned.has(v.id));
  let drop: Set<string> | undefined;
  if (ended.length > maxEnded) {
    const newest = [...ended].sort((a, b) => (b.endedAt ?? b.lastEventAt) - (a.endedAt ?? a.lastEventAt)).slice(0, maxEnded);
    const keepIds = new Set(newest.map((v) => v.id));
    drop = new Set(ended.filter((v) => !keepIds.has(v.id)).map((v) => v.id));
  }
  const out: SessionView[] = [];
  for (const v of views) {
    if (drop?.has(v.id)) continue;
    out.push(v.state === "ended" || v.hidden ? slimView(v) : trimLive(v, keep));
  }
  return out;
}
