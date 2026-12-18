// Kiểu IPC renderer cho "quota" (hạn mức Claude/Codex). Khớp với src/main/features/quota.ts.
export {};

declare global {
  interface QuotaWindowView { minutes: number; used: number; resetsAt?: number; fullIn?: number }
  interface QuotaLocalView { today: number; h5: number; d7: number; cacheRead7d: number; last: number }
  type QuotaStatusLineState = "none" | "ours" | "chained" | "foreign" | "unsupported" | "error";
  interface QuotaViewData {
    readAt: number;
    scanning: boolean;
    claude: {
      saved: { windows: QuotaWindowView[]; updated: number } | null;
      local: QuotaLocalView | null;
      statusline: { state: QuotaStatusLineState; hook: boolean; message?: string };
    };
    codex: { windows: QuotaWindowView[]; at?: number; disabled?: boolean; local: QuotaLocalView | null };
  }
  type QuotaActionResultData =
    | { ok: true; changed: boolean; backup: string | null; state: Exclude<QuotaStatusLineState, "error"> }
    | { ok: false; error: "confirm" | "target" | "unsupported" | "too-long" | "bad-json" | "failed"; message: string };

  interface IslandApi {
    quota: {
      methods: {
        get(): Promise<QuotaViewData>;
        "statusline-enable"(confirm: boolean): Promise<QuotaActionResultData>;
        "statusline-disable"(confirm: boolean): Promise<QuotaActionResultData>;
      };
      events: { changed: undefined };
    };
  }
}
