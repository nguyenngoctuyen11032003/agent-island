import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxDigest, InboxFilter, InboxHealthView, InboxListResult } from "../../core/inbox-ipc";
import { inbox, onInboxChanged } from "./client";

/** Số tin xin mỗi lần; cuộn gần cuối thì xin thêm một trang (limit tăng dần, main trả theo chỉ mục nên rẻ). */
export const PAGE = 200;
/** Gom các sự kiện "changed" dồn dập (bão tin) thành tối đa một lần tải mỗi 400 ms. */
const CHANGED_THROTTLE_MS = 400;
const HEALTH_POLL_MS = 60_000;

export type LoadStatus = "loading" | "ready" | "error";

export interface InboxData {
  status: LoadStatus;
  /** Đang tải lại nhưng vẫn giữ kết quả cũ trên màn hình. */
  refreshing: boolean;
  result: InboxListResult | null;
  /** Main còn tin chưa gửi (kết quả đầy đúng limit). */
  hasMore: boolean;
  health: InboxHealthView[];
  digest: InboxDigest | null;
  reload(): void;
  loadMore(): void;
  dropDigest(): void;
}

export function useInbox(filter: InboxFilter, text: string): InboxData {
  // limit gắn với (bộ lọc, từ khóa): đổi bộ lọc tự về trang đầu mà không phải tải hai lần.
  const key = `${filter}\u0000${text}`;
  const [page, setPage] = useState({ key, limit: PAGE });
  const limit = page.key === key ? page.limit : PAGE;
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [refreshing, setRefreshing] = useState(false);
  const [result, setResult] = useState<InboxListResult | null>(null);
  const [health, setHealth] = useState<InboxHealthView[]>([]);
  const [digest, setDigest] = useState<InboxDigest | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const my = ++seq.current;
    setRefreshing(true);
    const q = { filter, limit, ...(text ? { text } : {}) };
    inbox.list(q).then((r) => {
      if (my !== seq.current) return;                 // phản hồi cũ (đã đổi bộ lọc): bỏ
      setResult(r && Array.isArray(r.items) ? r : { items: [], counts: { total: 0, unread: 0, urgentUnread: 0, silenced: 0, held: 0 }, query: q });
      setStatus("ready");
      setRefreshing(false);
    }, () => {
      if (my !== seq.current) return;
      setStatus((s) => (s === "ready" ? "ready" : "error"));  // lỗi khi làm mới nền: giữ danh sách cũ
      setRefreshing(false);
    });
  }, [filter, text, limit, tick]);

  const side = useCallback(() => {
    inbox.health().then((h) => setHealth(Array.isArray(h) ? h : []), () => setHealth([]));
    inbox.digest().then((d) => setDigest(d && d.total > 0 ? d : null), () => setDigest(null));
  }, []);

  useEffect(() => {
    side();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onInboxChanged(() => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; setTick((x) => x + 1); side(); }, CHANGED_THROTTLE_MS);
    });
    const poll = setInterval(side, HEALTH_POLL_MS);
    return () => { off(); clearInterval(poll); if (timer) clearTimeout(timer); };
  }, [side]);

  const reload = useCallback(() => { setStatus((s) => (s === "error" ? "loading" : s)); setTick((x) => x + 1); side(); }, [side]);
  const hasMore = !!result && result.items.length >= limit;
  const loadMore = useCallback(() => { if (hasMore && !refreshing) setPage({ key, limit: limit + PAGE }); }, [hasMore, refreshing, key, limit]);
  const dropDigest = useCallback(() => setDigest(null), []);

  return { status, refreshing, result, hasMore, health, digest, reload, loadMore, dropDigest };
}
