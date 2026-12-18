// Chi tiết phiên đã xong/ẩn: ảnh chụp `state` chỉ mang bản cắt gọn (core/session-slim.ts, `slim: true`); mở màn chi tiết thì lấy bản đầy đủ theo yêu cầu.
// Không có cầu IPC / lỗi → giữ bản cắt gọn (màn chi tiết vẫn hiện đầu trang và số liệu, dòng thời gian trống), không ném.
import { useEffect, useState } from "react";
import type { SessionView } from "../../core/types";
import { agentxApi } from "./client";

/** Chấp nhận kết quả main chỉ khi đúng phiên và `timeline` là mảng; ngược lại null. */
export function acceptDetail(id: string, x: unknown): SessionView | null {
  const o = x as Partial<SessionView> | null;
  return o && typeof o === "object" && o.id === id && Array.isArray(o.timeline) ? (o as SessionView) : null;
}

/** `session` thường → trả nguyên; `session.slim` → tải bản đầy đủ rồi ghép (giữ `displayName`/`context` của ảnh chụp). */
export function useSessionDetail(session: SessionView | undefined): SessionView | undefined {
  const id = session?.id, slim = session?.slim === true;
  const [full, setFull] = useState<SessionView | null>(null);
  useEffect(() => {
    setFull(null);
    if (!id || !slim) return;
    let live = true;
    Promise.resolve().then(() => agentxApi.detail(id)).then((x) => { if (live) setFull(acceptDetail(id, x)); }, () => undefined);
    return () => { live = false; };
  }, [id, slim]);
  if (!session) return undefined;
  if (!slim || !full) return session;
  const { slim: _slim, ...rest } = full;
  return { ...rest, displayName: session.displayName, ...(session.context !== undefined ? { context: session.context } : {}) };
}
