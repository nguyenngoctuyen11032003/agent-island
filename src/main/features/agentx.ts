import type { FeatureContext } from "../ipc-registry";
import { hub } from "../app/agents-hub";
import { views } from "../app/snapshot";
import { detailView } from "../../core/session-slim";
import { ackFromRenderer } from "../app/notice-ack";

/**
 * Feature "agentx" (M6, 10.5): trải nghiệm phiên — cảnh báo, tóm tắt, ghim, đổi tên, ẩn phiên cũ.
 * Kênh (AGENTX_CHANNELS): insights · pin(sessionId,on) · rename(sessionId,name) · hideOld(hours) · dismissInsight(id) · setView({groupByProject?,onlyNeedsMe?}).
 * `detail(sessionId)`: bản ĐẦY ĐỦ (60 mục cuối dòng thời gian) của phiên đã xong/ẩn mà ảnh chụp `state` chỉ gửi bản cắt gọn (core/session-slim.ts); null nếu phiên không còn.
 * Sự kiện: agentx:changed (có cảnh báo/tóm tắt mới).
 */
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

export function register(f: FeatureContext): void {
  f.handle("agentx:insights", () => ({ insights: hub.agentx?.insights() ?? [], summaries: hub.agentx?.summaries() ?? [] }));
  f.handle("agentx:pin", (_e, sid: unknown, on: unknown) => (id(sid) && typeof on === "boolean" ? hub.agentx?.pin(sid, on) ?? false : false));
  f.handle("agentx:rename", (_e, sid: unknown, name: unknown) => (id(sid) && typeof name === "string" && name.length <= 200 ? hub.agentx?.rename(sid, name) ?? false : false));
  f.handle("agentx:hideOld", (_e, hours: unknown) => (typeof hours === "number" && Number.isFinite(hours) && hours >= 0 ? hub.agentx?.hideOld(hours) ?? false : false));
  f.handle("agentx:dismissInsight", (_e, iid: unknown) => (id(iid) ? hub.agentx?.dismiss(iid) ?? false : false));
  // Nhấp vào thông báo = đã đọc (hộp thư đánh dấu đã đọc, popup đóng; thẻ quyền chưa quyết chỉ "đã xem"). Dữ liệu renderer được kiểm trong notice-ack.ts.
  f.handle("agentx:ack", (_e, payload: unknown) => ackFromRenderer(payload));
  f.handle("agentx:detail", (_e, sid: unknown) => { if (!id(sid)) return null; const v = views().find((x) => x.id === sid); return v ? detailView(v) : null; });
  f.handle("agentx:setView", (_e, patch: unknown) => {
    const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
    const out: { groupByProject?: boolean; onlyNeedsMe?: boolean; sortMode?: "status" | "project" | "recent" } = {};
    if (typeof p.groupByProject === "boolean") out.groupByProject = p.groupByProject;
    if (typeof p.onlyNeedsMe === "boolean") out.onlyNeedsMe = p.onlyNeedsMe;
    if (p.sortMode === "status" || p.sortMode === "project" || p.sortMode === "recent") out.sortMode = p.sortMode;
    return hub.agentx?.setView(out) ?? false;
  });
}
