import { useCallback } from "react";
import { useLiveRegion } from "../design/live";
import { announce, announceForMessage, announceForPermission, type AnnounceOpts } from "./announce";
import type { LiveData, LiveKind } from "./live-message";

/**
 * Hook đọc thông báo qua `<LiveRegion>` của design/live.tsx (gắn MỘT lần ở gốc cửa sổ).
 * `useAnnounce({ lang, privacy })` -> { announce, permission, message }, hàm ổn định theo (lang, privacy).
 */
export function useAnnounce(opts: AnnounceOpts) {
  const say = useLiveRegion();
  const { lang, privacy } = opts;
  return {
    announce: useCallback((kind: LiveKind, data: LiveData = {}) => announce(say, kind, data, { lang, privacy }), [say, lang, privacy]),
    permission: useCallback((data: Parameters<typeof announceForPermission>[1]) => announceForPermission(say, data, { lang, privacy }), [say, lang, privacy]),
    message: useCallback((data: Parameters<typeof announceForMessage>[1]) => announceForMessage(say, data, { lang, privacy }), [say, lang, privacy]),
  };
}
