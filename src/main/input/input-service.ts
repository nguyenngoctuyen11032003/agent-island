import { isValidAccelerator } from "../../core/hotkey";
import type { FocusMode, FocusPhase } from "./focus-mode";
import type { ForegroundTracker } from "./foreground-win";

/**
 * Dịch vụ `input:*` (M7): phím tắt toàn cục của chế độ "tập trung vào island" + xử lý IPC. KHÔNG import electron
 * (mọi thứ đi qua `InputDeps`), để kiểm bằng cổng giả; features/input.ts chỉ nối cổng thật.
 */
export interface InputDeps {
  focus: FocusMode;
  foreground: ForegroundTracker;
  /** Giá trị UiSettings.focusHotkey hiện tại (chưa kiểm). */
  getHotkey(): unknown;
  hotkey: {
    register(accelerator: string, cb: () => void): boolean;
    unregister(accelerator: string): void;
    isRegistered(accelerator: string): boolean;
  };
  /** Người gọi IPC có phải cửa sổ island / Cài đặt của chính app không. */
  trustedSender(e: unknown): boolean;
  platform: NodeJS.Platform;
  log(msg: string): void;
}

export interface InputStatus {
  /** Hệ điều hành có hỗ trợ chế độ này (cần đọc/trả cửa sổ foreground: Windows). */
  supported: boolean;
  hotkey: string;
  registered: boolean;
  /** Phím tắt đã đặt nhưng không đăng ký được (đang bị ứng dụng khác chiếm). */
  failed: boolean;
  phase: FocusPhase;
}
export interface InputResult { ok: boolean; phase: FocusPhase; reason?: "untrusted" | "unsupported" | "refused" }

export interface InputService {
  /** Đồng bộ đăng ký phím tắt với cài đặt. Gọi lại được bất cứ lúc nào (idempotent): ai đó gọi unregisterAll() thì tự đăng ký lại. */
  applyHotkey(): void;
  focusIsland(e: unknown, args: unknown[]): Promise<InputResult>;
  releaseFocus(e: unknown, args: unknown[]): Promise<InputResult>;
  status(): InputStatus;
  dispose(): void;
}

const RELEASE_REASONS = ["escape", "ipc"] as const;

export function createInputService(d: InputDeps): InputService {
  let registered = "";
  let failed = false;

  const wanted = (): string => { const v = d.getHotkey(); return typeof v === "string" && v !== "" && isValidAccelerator(v) ? v : ""; };

  const service: InputService = {
    applyHotkey() {
      if (d.platform !== "win32") return;
      const want = wanted();
      if (want === registered && (want === "" || d.hotkey.isRegistered(want))) return; // không có gì đổi và vẫn còn hiệu lực
      if (registered && registered !== want) { try { d.hotkey.unregister(registered); } catch { /* bỏ qua */ } }
      registered = "";
      failed = false;
      if (want === "") {
        void d.focus.release("disabled");
        d.foreground.stop();
        return;
      }
      let ok = false;
      try { ok = d.hotkey.register(want, () => { void d.focus.request({ allowed: true }); }); } catch { ok = false; }
      if (ok) { registered = want; d.foreground.prewarm(); }
      else { failed = true; d.log(`[input] không đăng ký được phím tắt focus: ${want}`); }
    },
    async focusIsland(e, _args) {
      if (!d.trustedSender(e)) return { ok: false, phase: d.focus.phase(), reason: "untrusted" };
      if (d.platform !== "win32") return { ok: false, phase: d.focus.phase(), reason: "unsupported" };
      const before = d.focus.phase();
      const entered = await d.focus.request({ allowed: true });
      // Đang trong chế độ thì yêu cầu này là "thoát" (bật/tắt): vẫn là thành công.
      if (entered || before !== "idle") return { ok: true, phase: d.focus.phase() };
      return { ok: false, phase: d.focus.phase(), reason: "refused" };
    },
    async releaseFocus(e, args) {
      if (!d.trustedSender(e)) return { ok: false, phase: d.focus.phase(), reason: "untrusted" };
      const r = args[0];
      const reason = typeof r === "string" && (RELEASE_REASONS as readonly string[]).includes(r) ? (r as (typeof RELEASE_REASONS)[number]) : "ipc";
      await d.focus.release(reason);
      return { ok: true, phase: d.focus.phase() };
    },
    status() {
      const w = wanted();
      return { supported: d.platform === "win32", hotkey: w, registered: registered !== "" && registered === w, failed, phase: d.focus.phase() };
    },
    dispose() {
      if (registered) { try { d.hotkey.unregister(registered); } catch { /* bỏ qua */ } registered = ""; }
      d.focus.dispose();
      d.foreground.stop();
    },
  };
  return service;
}
