import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandResult, ControlsCommand, ControlsState } from "../../main/modules/controls-win/types";
import { api, onEvent } from "../ipc-ns";
import { begin, prune, settle, type Overrides } from "./optimistic";

const LEASE_RENEW_MS = 3000;
/** Hotspot có thể mất tới 30 s (main chờ 25–30 s): giá trị chờ không được hết hạn trước lệnh. */
const PENDING_MAX_MS = 40_000;

const isState = (s: unknown): s is ControlsState => {
  const x = s as Partial<ControlsState> | null | undefined;
  return !!x && !!x.wifi && !!x.bluetooth && !!x.audio && Array.isArray(x.wifi.networks) && Array.isArray(x.bluetooth.devices) && Array.isArray(x.audio.outputs) && Array.isArray(x.audio.apps);
};

/**
 * Trạng thái Điều khiển nhanh cho tab đang mở: lấy ảnh chụp, nghe sự kiện controls:state, gia hạn lease poll mỗi 3 s
 * (main dừng poll khi hết lease 6 s, nên cửa sổ chết/ngủ cũng không làm poll chạy mãi), dừng khi rời tab hoặc cửa sổ ẩn.
 */
export function useControls() {
  const [server, setServer] = useState<ControlsState | null>(null);
  const [ov, setOv] = useState<Overrides>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const c = api("controls");
    let alive = true;
    // Trả lời thiếu / sai dạng (kênh chưa đăng ký, feature lỗi) → báo lỗi kèm nút Thử lại thay vì khung chờ mãi hoặc làm sập tab.
    const take = (s: unknown, first: boolean) => {
      if (!alive) return;
      if (isState(s)) { setServer(s); setFailed(false); } else if (first) setFailed(true);
    };
    void Promise.resolve().then(() => c.state()).then((s) => take(s, true), () => take(null, true));
    const off = onEvent("controls", "state", (s) => take(s, false));
    const lease = () => { if (!document.hidden) void c.watch(true).catch(() => {}); };
    lease();
    const timer = setInterval(() => { lease(); setOv((o) => prune(o, Date.now(), PENDING_MAX_MS)); }, LEASE_RENEW_MS);
    const vis = () => { if (document.hidden) void c.watch(false).catch(() => {}); else lease(); };
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      off();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", vis);
      void c.watch(false).catch(() => {});
    };
  }, [attempt]);
  const retry = useCallback(() => { setFailed(false); setAttempt((n) => n + 1); }, []);

  /** Chạy lệnh; nếu có `key`, giao diện hiện `value` ngay cho tới khi lệnh xong (lỗi → tự về giá trị thật). */
  const run = useCallback(async (cmd: ControlsCommand, key?: string, value?: unknown): Promise<CommandResult> => {
    const n = ++seq.current;
    if (key) setOv((o) => begin(o, key, value, n, Date.now()));
    let r: CommandResult;
    try { r = (await api("controls").cmd(cmd)) ?? { ok: false, reason: "error" }; } catch { r = { ok: false, reason: "error" }; }
    if (key) setOv((o) => settle(o, key, n));
    return r;
  }, []);

  return { server, ov, run, failed, retry };
}
