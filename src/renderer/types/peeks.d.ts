// Kiểu IPC renderer cho "peeks" (Agent F). Kênh main: src/main/features/peeks.ts.
import type { PeekData, PeekKind, RawState } from "../../core/peek-rules";

export {};
declare global {
  interface IslandApi {
    peeks: {
      methods: {
        /** Trạng thái đọc gần nhất (không có id thiết bị) + peek đang hiện. */
        status(): Promise<{ running: boolean; state?: Omit<RawState, "devId">; current?: { key: string; kind: PeekKind; data: PeekData; until: number } }>;
        /** Hiện thử một peek; false nếu module đang tắt. */
        test(kind: PeekKind): Promise<boolean>;
      };
      events: {};
    };
  }
}
