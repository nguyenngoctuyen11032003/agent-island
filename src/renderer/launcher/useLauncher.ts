// Hook của Launcher: bọc kho trạng thái thuần (controller.ts) bằng useSyncExternalStore. Gọi `lnc:query/run/hide` qua bridge.ts.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createLncBridge, type LncBridge } from "./bridge";
import { createLauncherController, type LncController, type LncState } from "./controller";

export interface UseLauncherOpts {
  /** Tiêm cầu nối (test); mặc định window.island. */
  bridge?: LncBridge;
  /** Chuỗi hiển thị khi chạy lỗi mà main không nói gì. */
  runFailText?: string;
}

/** Trả `[trạng thái, bộ điều khiển]`; bộ điều khiển ổn định suốt vòng đời component. Mở truy vấn đầu tiên khi gắn vào. */
export function useLauncher(o: UseLauncherOpts = {}): [LncState, LncController] {
  const ctl = useMemo(() => createLauncherController({ bridge: o.bridge ?? createLncBridge(), runFailText: o.runFailText }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [o.bridge]);
  useEffect(() => { ctl.start(); return () => ctl.dispose(); }, [ctl]);
  const state = useSyncExternalStore(ctl.subscribe, ctl.getState, ctl.getState);
  return [state, ctl];
}
