/**
 * `island://` (13.2). Chỉ MỞ màn hình/gợi ý; không bao giờ thực thi lệnh, đọc tệp hay mở URL khác.
 * Phân tích bằng `parseIslandUrl` (lõi); mọi hành động nhạy cảm (bắt đầu tập trung…) chỉ gọi dep tương ứng, và dep PHẢI hỏi xác nhận
 * trong island trước khi làm thật. Không ném, không log nội dung URL (URL do bên ngoài kiểm soát).
 */
import { parseIslandUrl } from "../../core/la-url";
import { LA_URL_SCHEME, type LaResult, type LaUrlAction } from "../../core/m9-types";

export interface IslandUrlDeps {
  /** Mở một tab đã biết (tên đã qua regex; dep tự kiểm với danh sách tab thật). */
  openTab(tab: string): void;
  /** Cuộn/hiện một activity theo id. */
  showActivity(id: string): void;
  /** Gợi ý bắt đầu phiên tập trung: dep CHỈ mở hộp xác nhận trong island, không tự bắt đầu. */
  startFocus(): void;
  log?(msg: string): void;
}

export function handleIslandUrl(url: unknown, deps: IslandUrlDeps): LaResult<LaUrlAction> {
  const log = (m: string): void => { try { deps.log?.(m); } catch { /* bỏ qua */ } };
  const r = parseIslandUrl(typeof url === "string" ? url : "");
  if (!r.ok) { log("island://: từ chối URL không hợp lệ"); return r; }
  try {
    switch (r.value.host) {
      case "open": deps.openTab(r.value.arg as string); break;
      case "activity": deps.showActivity(r.value.arg as string); break;
      case "focus": deps.startFocus(); break;
    }
  } catch {
    log("island://: lỗi khi mở màn hình");
    return { ok: false, error: { code: "internal", message: "Không mở được màn hình yêu cầu" } };
  }
  log(`island://${r.value.host}: đã chuyển cho island`);
  return r;
}

/** Phần của Electron `app` mà ta dùng (tiêm để test). */
export interface ProtocolApp {
  setAsDefaultProtocolClient(protocol: string, path?: string, args?: string[]): boolean;
  removeAsDefaultProtocolClient(protocol: string, path?: string, args?: string[]): boolean;
}
export interface ProtocolRegistrar {
  /** Idempotent: bật → đăng ký `island://` với hệ điều hành; tắt → gỡ. */
  apply(enabled: boolean): void;
  /** `argv` của lần khởi chạy thứ hai (Windows) hoặc của chính tiến trình: xử lý URL `island://…` đầu tiên (nếu có). Trả true nếu có xử lý. */
  handleArgv(argv: readonly string[]): boolean;
  /** Sự kiện `open-url` (macOS) hoặc URL đã tách sẵn. */
  handleUrl(url: string): void;
  readonly enabled: boolean;
}
export interface ProtocolOpts {
  /** Dev (electron .): cần execPath + [đường dẫn app] khi đăng ký. */
  execPath?: string;
  args?: string[];
  log?(msg: string): void;
}

const PREFIX = `${LA_URL_SCHEME}://`;
/** Tìm đối số đầu tiên bắt đầu bằng island:// (so khớp không phân biệt hoa thường, ≤ 200 ký tự). */
export function extractIslandUrl(argv: readonly string[]): string | undefined {
  for (const a of argv) if (typeof a === "string" && a.length <= 200 && a.slice(0, PREFIX.length).toLowerCase() === PREFIX) return a;
  return undefined;
}

export function registerProtocol(app: ProtocolApp, handler: (url: string) => void, opts: ProtocolOpts = {}): ProtocolRegistrar {
  let on = false;
  const log = (m: string): void => { try { opts.log?.(m); } catch { /* bỏ qua */ } };
  const call = (fn: "setAsDefaultProtocolClient" | "removeAsDefaultProtocolClient"): boolean => {
    try { return opts.execPath ? app[fn](LA_URL_SCHEME, opts.execPath, opts.args ?? []) : app[fn](LA_URL_SCHEME); } catch { return false; }
  };
  return {
    apply(enabled) {
      if (enabled === on) return;
      const okk = call(enabled ? "setAsDefaultProtocolClient" : "removeAsDefaultProtocolClient");
      if (!okk) log(enabled ? "Không đăng ký được island:// với Windows" : "Không gỡ được island:// khỏi Windows");
      on = enabled && okk;
      if (!enabled) on = false;
    },
    handleArgv(argv) {
      const u = extractIslandUrl(argv);
      if (u === undefined || !on) return false;
      handler(u);
      return true;
    },
    handleUrl(url) { if (on) handler(url); },
    get enabled() { return on; },
  };
}
