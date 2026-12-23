import type { ProviderProbe } from "../../../core/agent-mode";

/** Đang "chưa sẵn sàng" thì dò lại, nhưng không dày hơn chừng này. */
const RETRY_MS = 3000;

/**
 * Có Claude Code/Codex dùng được để làm việc thật không (đọc đồng bộ khi dựng lời nhắc chat). Người dùng có thể đăng nhập bất cứ lúc nào,
 * nên khi câu trả lời là "chưa" thì mỗi lần được hỏi lại dò ở nền; nếu không, trợ lý cứ nói "không làm được" tới khi mở lại ứng dụng.
 */
export function workReadiness(probes: () => Promise<{ claude?: ProviderProbe; codex?: ProviderProbe }>, now: () => number = Date.now) {
  let ok = true, at = -Infinity, busy = false;
  const check = (): void => {
    if (busy) return;
    busy = true; at = now();
    void probes().then((p) => { ok = [p.claude, p.codex].some((x) => !!x && x.installed && x.loggedIn !== false); }, () => undefined).finally(() => { busy = false; });
  };
  return { check, ready: (): boolean => { if (!ok && now() - at >= RETRY_MS) check(); return ok; } };
}
