import { useCallback, useEffect, useRef, useState } from "react";
import type { InboxDigest, InboxFilter, InboxHealthView, InboxListResult } from "../../core/inbox-ipc";
import { inbox, onInboxChanged } from "./client";
import { fetchPages } from "./pages";
import { setVisibleInterval } from "../visible-interval";

/** Số tin mỗi trang; cuộn gần cuối thì xin thêm một trang (offset, nối ở renderer, mỗi lần IPC ≤ PAGE nên không chạm trần 500 của main). */
export const PAGE = 200;
/** Gom sự kiện "changed" dồn dập: tải NGAY khi sự kiện đầu tới (leading), rồi tối đa một lần mỗi 150 ms, có lần cuối (trailing). */
export const CHANGED_THROTTLE_MS = 150;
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
  const [page, setPage] = useState({ key, pages: 1 });
  const pages = page.key === key ? page.pages : 1;
  const limit = pages * PAGE;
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
    fetchPages(inbox.list, { filter, ...(text ? { text } : {}) }, pages, PAGE).then((r) => {
      if (my !== seq.current) return;                 // phản hồi cũ (đã đổi bộ lọc): bỏ
      setResult(r && Array.isArray(r.items) ? r : { items: [], counts: { total: 0, unread: 0, urgentUnread: 0, silenced: 0, held: 0 }, query: q });
      setStatus("ready");
      setRefreshing(false);
    }, () => {
      if (my !== seq.current) return;
      setStatus((s) => (s === "ready" ? "ready" : "error"));  // lỗi khi làm mới nền: giữ danh sách cũ
      setRefreshing(false);
    });
  }, [filter, text, limit, pages, tick]);

  const side = useCallback(() => {
    inbox.health().then((h) => setHealth(Array.isArray(h) ? h : []), () => setHealth([]));
    inbox.digest().then((d) => setDigest(d && d.total > 0 ? d : null), () => setDigest(null));
  }, []);

  useEffect(() => {
    side();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    const fire = () => { setTick((x) => x + 1); side(); };
    const arm = () => {
      timer = setTimeout(() => {
        timer = undefined;
        if (pending) { pending = false; fire(); arm(); }   // trailing: gom các sự kiện đến trong lúc chờ
      }, CHANGED_THROTTLE_MS);
    };
    const off = onInboxChanged(() => {
      if (timer) { pending = true; return; }
      fire();                                            // leading: tải ngay
      arm();
    });
    const stopPoll = setVisibleInterval(side, HEALTH_POLL_MS);
    return () => { off(); stopPoll(); if (timer) clearTimeout(timer); };
  }, [side]);

  const reload = useCallback(() => { setStatus((s) => (s === "error" ? "loading" : s)); setTick((x) => x + 1); side(); }, [side]);
  const hasMore = !!result && result.items.length >= limit;
  const loadMore = useCallback(() => { if (hasMore && !refreshing) setPage({ key, pages: pages + 1 }); }, [hasMore, refreshing, key, pages]);
  const dropDigest = useCallback(() => setDigest(null), []);

  return { status, refreshing, result, hasMore, health, digest, reload, loadMore, dropDigest };
}
