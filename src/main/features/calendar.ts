import type { FeatureContext } from "../ipc-registry";
import { bindCalendar, CAL_ID_RE, COLOR_RE, getCalendarService, type CalSettings } from "../modules/calendar";
import calendarFragment from "../settings-fragments/calendar";
import { fragmentOf } from "../settings-fragments";

/**
 * IPC "calendar:*" (Agent D). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi dịch vụ ở modules/calendar.ts.
 * Renderer không bao giờ nhận link iCal bản rõ; `join` nhận khóa sự kiện, không nhận URL.
 */
const KEY_MAX = 700;
const isKey = (k: unknown): k is string => typeof k === "string" && k.length > 0 && k.length <= KEY_MAX && k.split("|").length >= 3;
const isId = (x: unknown): x is string => typeof x === "string" && CAL_ID_RE.test(x);

export function register(ctx: FeatureContext): void {
  const settings = (): CalSettings => {
    const s = ctx.settings();
    const f = fragmentOf(s, calendarFragment);
    return { ...f, privacy: !!s.privacyMode, language: s.language === "en" ? "en" : "vi" };
  };
  bindCalendar({ settings, onChange: (st) => ctx.broadcast("calendar:changed", st), log: ctx.log });
  const svc = () => getCalendarService();

  ctx.handle("calendar:state", () => svc().state());
  ctx.handle("calendar:add", (_e, input) => {
    const r = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    if (typeof r.url !== "string" || r.url.length > 4096) return { ok: false, error: "invalid" };
    return svc().add({
      url: r.url,
      name: typeof r.name === "string" ? r.name.slice(0, 60) : undefined,
      color: typeof r.color === "string" && COLOR_RE.test(r.color) ? r.color : undefined,
    });
  });
  ctx.handle("calendar:update", (_e, id, patch) => {
    if (!isId(id) || !patch || typeof patch !== "object") return false;
    const p = patch as Record<string, unknown>;
    return svc().update(id, {
      name: typeof p.name === "string" ? p.name.slice(0, 60) : undefined,
      color: typeof p.color === "string" && COLOR_RE.test(p.color) ? p.color : undefined,
      enabled: typeof p.enabled === "boolean" ? p.enabled : undefined,
    });
  });
  ctx.handle("calendar:remove", (_e, id) => (isId(id) ? svc().remove(id) : false));
  ctx.handle("calendar:refresh", async (_e, id) => {
    if (id !== undefined && !isId(id)) return false;
    await svc().refresh(id);
    return true;
  });
  ctx.handle("calendar:join", (_e, key) => (isKey(key) ? svc().join(key) : false));
  ctx.handle("calendar:dismiss", (_e, key) => (isKey(key) ? svc().dismiss(key) : false));
  ctx.handle("calendar:upcoming", (_e, hours) => svc().upcoming(typeof hours === "number" && Number.isFinite(hours) ? hours : 24));

  // Cài đặt không có sự kiện "đổi" cho tính năng: so chữ ký mỗi 10 s (rẻ) để áp N phút / riêng tư ngay.
  let sig = JSON.stringify(settings());
  const poll = setInterval(() => {
    const next = JSON.stringify(settings());
    if (next !== sig) { sig = next; svc().settingsChanged(); }
  }, 10_000);
  poll.unref?.();
}
