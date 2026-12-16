import { PEEK_KINDS, type PeekKind } from "../../core/peek-rules";
import type { FeatureContext } from "../ipc-registry";
import { bindHost, peekStatus, testPeek } from "../modules/peeks";

/**
 * Feature "peeks" (Agent F). IPC: peeks:status → trạng thái đọc được gần nhất + peek đang hiện;
 * peeks:test(kind) → hiện thử một peek (trang Cài đặt). Module chạy nền: src/main/modules/peeks.ts.
 */
export function register(ctx: FeatureContext): void {
  bindHost(ctx.host);
  ctx.handle("peeks:status", () => peekStatus());
  ctx.handle("peeks:test", (_e, kind: unknown) => (typeof kind === "string" && (PEEK_KINDS as readonly string[]).includes(kind) ? testPeek(kind as PeekKind) : false));
}
