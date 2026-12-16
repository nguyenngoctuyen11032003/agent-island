import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandResult, ControlsCommand, ControlsState } from "../../main/modules/controls-win/types";
import { api, onEvent } from "../ipc-ns";
import { begin, prune, settle, type Overrides } from "./optimistic";

const LEASE_RENEW_MS = 3000;
const PENDING_MAX_MS = 20_000;

/**
 * Trạng thái Điều khiển nhanh cho tab đang mở: lấy ảnh chụp, nghe sự kiện controls:state, gia hạn lease poll mỗi 3 s
 * (main dừng poll khi hết lease 6 s, nên cửa sổ chết/ngủ cũng không làm poll chạy mãi), dừng khi rời tab hoặc cửa sổ ẩn.
 */
export function useControls() {
  const [server, setServer] = useState<ControlsState | null>(null);
  const [ov, setOv] = useState<Overrides>({});
  const seq = useRef(0);

  useEffect(() => {
    const c = api("controls");
    let alive = true;
    void c.state().then((s) => { if (alive) setServer(s); }, () => {});
    const off = onEvent("controls", "state", (s) => setServer(s));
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
  }, []);

  /** Chạy lệnh; nếu có `key`, giao diện hiện `value` ngay cho tới khi lệnh xong (lỗi → tự về giá trị thật). */
  const run = useCallback(async (cmd: ControlsCommand, key?: string, value?: unknown): Promise<CommandResult> => {
    const n = ++seq.current;
    if (key) setOv((o) => begin(o, key, value, n, Date.now()));
    let r: CommandResult;
    try { r = await api("controls").cmd(cmd); } catch { r = { ok: false, reason: "error" }; }
    if (key) setOv((o) => settle(o, key, n));
    return r;
  }, []);

  return { server, ov, run };
}
