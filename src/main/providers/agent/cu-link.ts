/**
 * Cầu nối tới "Điều khiển máy" của h-cu (src/main/cu/**, KHÔNG sửa). Hợp đồng: `buildMcpConfig()`, `cuSessionActive()`, `proposeCuSession()`, `startCuSessionForUser()`, `cuService()`.
 * Mô-đun h-cu có thể CHƯA có trên nhánh này (đang gộp song song): nạp trễ, an toàn — thiếu thì mọi hàm trả "không khả dụng" và giao diện ẨN lối vào điều khiển máy.
 * Test dùng `CuLink` giả (tests/agent-mode).
 */
import type { CuMcp } from "../../../core/agent-mode-args";

export interface CuStatusLite { supported: boolean; enabled: boolean; canStart: boolean }

/** Một hành động đã qua người gác h-cu (đường API dùng): trả ảnh/chữ. */
export interface CuActionResult { ok: boolean; text: string; image?: { data: string; mimeType: string; width: number; height: number }; code?: string }

export interface CuLink {
  /** Mô-đun điều khiển máy có mặt VÀ người dùng đã bật trong Cài đặt VÀ hệ điều hành hỗ trợ. */
  available(): boolean;
  /** Đang có phiên điều khiển máy (người dùng bắt đầu, đồng ý, hoặc tự mở theo đơn của họ). */
  active(): boolean;
  /** Hỏi người dùng bắt đầu phiên (thẻ xác nhận ở overlay của h-cu). true nếu đã bắt đầu. Không bao giờ tự bắt đầu. */
  propose(minutes: number): Promise<boolean>;
  /** Đơn trực tiếp của người dùng: mở phiên luôn nếu họ để autoStart (không thì hỏi). `reason` khi không mở được. */
  startForUser?(minutes: number, askedAt?: number): Promise<{ ok: boolean; reason?: string }>;
  /** Người dùng vừa nói/gõ thêm cho việc đang chạy: phiên đang tạm dừng vì họ chạm máy thì làm tiếp. Không có → bỏ qua (họ bấm Tiếp tục ở thẻ nổi). */
  resume?(): boolean;
  /** Việc dùng phiên này vừa xong lượt hoặc kết thúc: phiên nghỉ, người dùng chạm máy không bị coi là giành máy. */
  rest?(): void;
  /** Cấu hình MCP cho CLI (null nếu không có phiên). Có tác dụng phụ: sao chép máy chủ MCP ra ~/.agent-island. Token chỉ nằm trong `env`. */
  mcp(): CuMcp | null;
  /** Gọi một công cụ qua người gác (cùng lớp gác với MCP). null nếu không có phiên. */
  exec(tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CuActionResult> | null;
}

interface CuModule {
  buildMcpConfig(): { claudeArgs: string[]; codexArgs: string[]; env: Record<string, string> } | null;
  cuSessionActive(): boolean;
  proposeCuSession(minutes?: number): Promise<boolean>;
  startCuSessionForUser?(minutes?: number, askedAt?: number): Promise<{ ok: boolean; reason?: string }>;
  resumeCuSession?(): boolean;
  restCuSession?(): void;
  cuService(): { status(): CuStatusLite; connection(): { port: number; token: string } | null } | null;
}

/** Nạp mô-đun h-cu nếu có (require trễ, bọc try/catch). `loader` để test. */
export function createCuLink(loader: () => CuModule | null = defaultLoader, fetchFn: typeof fetch = fetch): CuLink {
  const mod = (() => { try { return loader(); } catch { return null; } })();
  const svc = () => { try { return mod?.cuService() ?? null; } catch { return null; } };
  return {
    available() { try { const s = svc()?.status(); return !!s && s.supported && s.enabled; } catch { return false; } },
    active() { try { return !!mod?.cuSessionActive(); } catch { return false; } },
    async propose(minutes) { try { return (await mod?.proposeCuSession(minutes)) === true; } catch { return false; } },
    async startForUser(minutes, askedAt) {
      try {
        if (mod?.startCuSessionForUser) return await mod.startCuSessionForUser(minutes, askedAt);
        return (await mod?.proposeCuSession(minutes)) === true ? { ok: true } : { ok: false, reason: "declined" };
      } catch { return { ok: false, reason: "helper-failed" }; }
    },
    resume() { try { return mod?.resumeCuSession?.() === true; } catch { return false; } },
    rest() { try { mod?.restCuSession?.(); } catch { /* mô-đun h-cu lỗi: phiên giữ nguyên */ } },
    mcp() {
      try {
        const c = mod?.buildMcpConfig();
        return c ? { claudeArgs: c.claudeArgs, codexArgs: c.codexArgs, env: c.env } : null;
      } catch { return null; }
    },
    exec(tool, args, signal) {
      const conn = (() => { try { return svc()?.connection() ?? null; } catch { return null; } })();
      if (!conn) return null;
      return (async () => {
        try {
          const r = await fetchFn(`http://127.0.0.1:${conn.port}/v1/action`, {
            method: "POST", signal, headers: { "content-type": "application/json", authorization: `Bearer ${conn.token}` }, body: JSON.stringify({ tool, args }),
          });
          const j = (await r.json()) as { ok?: boolean; text?: string; message?: string; code?: string; image?: { data: string; mimeType: string; width: number; height: number } };
          return j.ok === true ? { ok: true, text: String(j.text ?? ""), ...(j.image ? { image: j.image } : {}) } : { ok: false, text: String(j.message ?? "failed"), ...(j.code ? { code: j.code } : {}) };
        } catch (e) { return { ok: false, text: (e as Error).name === "AbortError" ? "cancelled" : "unreachable", code: "failed" }; }
      })();
    },
  };
}

function defaultLoader(): CuModule | null {
  // require TRỄ + đường dẫn tương đối tới src/main/cu (h-cu). Thiếu mô-đun ⇒ ném ⇒ null.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../../cu") as CuModule;
}
