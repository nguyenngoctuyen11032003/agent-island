// Kiểu IPC renderer cho "codex" — thuộc Agent C. Khớp với src/main/features/codex.ts.
export {};

declare global {
  type CodexHookState = "missing" | "unreadable" | "off" | "partial" | "on";
  interface CodexStatusView {
    platform: string;
    codexDir: string;
    dirExists: boolean;
    cliVersion: string | null;
    hooks: { state: CodexHookState; permissions: boolean; outdated?: boolean; error?: string };
    hookFile: boolean;
    node: boolean;
    /** Không có Node.js: hook chạy bằng PowerShell có sẵn của Windows. */
    psHook?: boolean;
    /** Hook đã cài đang gọi node mà không có Node.js. */
    needsNode?: boolean;
    /** Không có Node.js nhưng Cài/Cài lại sẽ dùng PowerShell. */
    psAvailable?: boolean;
    approveFromIsland: boolean;
  }
  type CodexActionResult =
    | { ok: true; changed: boolean; backup: string | null; nodeMissing?: boolean }
    | { ok: false; error: "no-codex" | "bad-json" | "busy" | "failed"; message: string };
  interface CodexTestResult { ok: boolean; steps: Array<{ id: "codex" | "hooks" | "node" | "deliver"; ok: boolean; detail?: string }>; sessionId?: string }
  interface CodexUsageWindow { minutes: number; used: number; resetsAt?: number; fullIn?: number }
  interface CodexUsageView { windows: CodexUsageWindow[]; at?: number; context?: number; codexRunning?: boolean; disabled?: boolean; readAt: number }

  interface IslandApi {
    codex: {
      methods: {
        status(): Promise<CodexStatusView>;
        "hooks-install"(permissions: boolean): Promise<CodexActionResult>;
        "hooks-uninstall"(): Promise<CodexActionResult>;
        test(): Promise<CodexTestResult>;
        usage(): Promise<CodexUsageView>;
      };
      events: { changed: undefined };
    };
  }
}
