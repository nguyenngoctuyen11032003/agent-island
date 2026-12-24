/**
 * Cầu nối tới "Điều khiển máy" của h-cu (src/main/cu/**). Hợp đồng: `buildMcpConfig()`, `cuSessionActive()`, `startCuSession()`, `startCuSessionForUser()`, `cuService()`.
 * Mô-đun h-cu có thể CHƯA có trên nhánh này (đang gộp song song): nạp trễ, an toàn — thiếu thì mọi hàm trả "không khả dụng" và giao diện ẨN lối vào điều khiển máy.
 * Test dùng `CuLink` giả (tests/agent-mode).
 */
import { request } from "node:http";
import type { CuMcp } from "../../../core/agent-mode-args";

export interface CuStatusLite { supported: boolean; enabled: boolean; canStart: boolean }

/** Một hành động đã qua người gác h-cu (đường API dùng): trả ảnh/chữ. */
export interface CuActionResult { ok: boolean; text: string; image?: { data: string; mimeType: string; width: number; height: number }; code?: string }

export interface CuLink {
  /** Mô-đun điều khiển máy có mặt VÀ người dùng đã bật trong Cài đặt VÀ hệ điều hành hỗ trợ. */
  available(): boolean;
  /** Đang có phiên điều khiển máy (người dùng bấm, hoặc mở theo đơn của họ). */
  active(): boolean;
  /** NGƯỜI DÙNG vừa bấm chạy việc có điều khiển máy (hộp Làm việc, đường API): mở phiên luôn. */
  start(): Promise<{ ok: boolean; reason?: string }>;
  /** Đơn trực tiếp của người dùng: mở phiên luôn; họ đã tắt sau `askedAt` thì `reason: "declined"`. */
  startForUser(askedAt?: number): Promise<{ ok: boolean; reason?: string }>;
  /** Người dùng vừa nói/gõ thêm cho việc đang chạy: trợ lý đang nhường họ thì làm tiếp luôn. */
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
  startCuSession(): Promise<{ ok: boolean; reason?: string }>;
  startCuSessionForUser(askedAt?: number): Promise<{ ok: boolean; reason?: string }>;
  resumeCuSession?(): boolean;
  restCuSession?(): void;
  cuService(): { status(): CuStatusLite; connection(): { port: number; token: string } | null } | null;
}

/** Nạp mô-đun h-cu nếu có (require trễ, bọc try/catch). `loader` để test. */
export function createCuLink(loader: () => CuModule | null = defaultLoader, fetchFn: typeof fetch = patientFetch): CuLink {
  const mod = (() => { try { return loader(); } catch { return null; } })();
  const svc = () => { try { return mod?.cuService() ?? null; } catch { return null; } };
  return {
    available() { try { const s = svc()?.status(); return !!s && s.supported && s.enabled; } catch { return false; } },
    active() { try { return !!mod?.cuSessionActive(); } catch { return false; } },
    async start() { try { return (await mod?.startCuSession()) ?? { ok: false, reason: "unsupported" }; } catch { return { ok: false, reason: "helper-failed" }; } },
    async startForUser(askedAt) { try { return (await mod?.startCuSessionForUser(askedAt)) ?? { ok: false, reason: "unsupported" }; } catch { return { ok: false, reason: "helper-failed" }; } },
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

/**
 * POST tới người gác mà KHÔNG có hạn chờ: một lời gọi được giữ suốt lúc trợ lý nhường người dùng (có thể rất lâu),
 * còn fetch của Node tự bỏ sau 300 s không thấy phản hồi. Chỉ dùng đúng phần của `fetch` mà `exec` cần.
 */
const patientFetch = ((url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => new Promise((resolve, reject) => {
  const req = request(url, { method: init.method, headers: init.headers, ...(init.signal ? { signal: init.signal } : {}) }, (res) => {
    const parts: Buffer[] = [];
    res.on("data", (b: Buffer) => parts.push(b));
    res.on("end", () => resolve({ json: async () => JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown }));
    res.on("error", reject);
  });
  req.on("error", reject);
  req.end(init.body);
})) as unknown as typeof fetch;

function defaultLoader(): CuModule | null {
  // require TRỄ + đường dẫn tương đối tới src/main/cu (h-cu). Thiếu mô-đun ⇒ ném ⇒ null.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../../cu") as CuModule;
}
