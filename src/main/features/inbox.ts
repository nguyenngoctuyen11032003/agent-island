import type { InboxMarkAction, InboxQuery, InboxSettings } from "../../core/inbox-ipc";
import type { FeatureContext } from "../ipc-registry";
import { bindInbox, getInbox, inboxMode } from "../modules/inbox";
import { applySettings } from "../app/settings-apply";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import inboxFragment from "../settings-fragments/inbox";

/**
 * IPC "inbox:*" (M2). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi dịch vụ ở modules/inbox.ts.
 * Renderer không nhận deepLink hay chữ của tin nhạy cảm (service.toView đã loại). Mã OTP chỉ ra qua `inbox:otp` (RAM, null khi che).
 * Module tắt/chưa chạy → trả giá trị rỗng, không ném.
 */
const ID = /^[A-Za-z0-9:_|.-]{1,200}$/;
const FIX = /^fix:[A-Za-z0-9:_.-]{1,100}$/;
const FILTERS = new Set(["all", "urgent", "people", "work", "other", "silenced"]);
const ACTIONS = new Set<string>(["read", "unread", "handled", "dismissed", "pin", "unpin", "mute-conversation", "unmute-conversation", "always-important", "never-show-kind"]);
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const EMPTY = { items: [], counts: { total: 0, unread: 0, urgentUnread: 0, silenced: 0, held: 0 } };

export function register(ctx: FeatureContext): void {
  bindInbox({
    broadcast: (ch, d) => ctx.broadcast(ch, d),
    patchSettings: (p: Partial<InboxSettings>) => {
      const cur = ctx.settings();
      const features = mergeFeatures(cur.features, { inbox: p });
      void applySettings({ ...cur, features });
      return fragmentOf({ features }, inboxFragment);
    },
  });
  const svc = () => getInbox();

  // Kho hộp thư chỉ đọc "lưu bền / số ngày giữ / số mục tối đa" lúc mở: đổi thì mở lại (nhất là tắt lưu bền phải thôi ghi đĩa ngay).
  const storeKey = (s: Parameters<typeof fragmentOf>[0]) => { const f = fragmentOf(s, inboxFragment); return JSON.stringify([f.persist, f.retentionDaysMessages, f.retentionDaysCalendar, f.maxItems]); };
  ctx.onSettings((next, prev) => {
    if (storeKey(next) === storeKey(prev) || !svc()) return;
    void ctx.host.stopModule("inbox").then(() => ctx.host.startModule("inbox"));
  });
  ctx.handle("inbox:list", (_e, q: unknown) => {
    const r = rec(q);
    const query: InboxQuery = {
      filter: (typeof r.filter === "string" && FILTERS.has(r.filter) ? r.filter : "all") as InboxQuery["filter"],
      limit: typeof r.limit === "number" && r.limit >= 1 && r.limit <= 500 ? Math.floor(r.limit) : 100,
      ...(typeof r.offset === "number" && r.offset >= 0 && r.offset <= 1_000_000 ? { offset: Math.floor(r.offset) } : {}),
      ...(typeof r.text === "string" && r.text.length <= 200 ? { text: r.text } : {}),
      ...(r.includeHandled === true ? { includeHandled: true } : {}),
    };
    return svc()?.list(query) ?? { ...EMPTY, query };
  });
  ctx.handle("inbox:mark", (_e, id: unknown, action: unknown) => (isId(id) && typeof action === "string" && ACTIONS.has(action) ? svc()?.mark(id, action as InboxMarkAction) ?? false : false));
  ctx.handle("inbox:markAll", (_e, action: unknown, ids: unknown) => {
    if (action !== "read" && action !== "handled") return 0;
    const list = Array.isArray(ids) ? ids.filter(isId).slice(0, 5000) : undefined;
    return svc()?.markAll(action, list) ?? 0;
  });
  ctx.handle("inbox:snooze", (_e, ids: unknown, until: unknown) => {
    if (!Array.isArray(ids) || typeof until !== "number" || !Number.isFinite(until)) return false;
    const now = Date.now();
    if (until < now || until > now + 366 * 86_400_000) return false;
    return svc()?.snooze(ids.filter(isId).slice(0, 5000), Math.floor(until)) ?? false;
  });
  ctx.handle("inbox:explain", (_e, id: unknown) => (isId(id) ? svc()?.explain(id) ?? null : null));
  ctx.handle("inbox:health", () => svc()?.health() ?? []);
  ctx.handle("inbox:selfTest", async () => (await svc()?.selfTest()) ?? { ok: false, error: "inbox-off" });
  ctx.handle("inbox:wipe", async () => (await svc()?.wipe()) ?? false);
  ctx.handle("inbox:settings", () => ({ ...fragmentOf(ctx.settings(), inboxFragment), storage: inboxMode() ?? null }));
  ctx.handle("inbox:setSettings", (_e, patch: unknown) => {
    const cur = ctx.settings();
    const features = mergeFeatures(cur.features, { inbox: rec(patch) });
    void applySettings({ ...cur, features });
    return fragmentOf({ features }, inboxFragment);
  });
  ctx.handle("inbox:digest", () => svc()?.digest() ?? null);
  // Đóng thẻ "Bạn đã bỏ lỡ": các tin trong đó không hiện lại ở lần hỏi sau (không đổi trạng thái tin). Trả số tin đã đánh dấu.
  ctx.handle("inbox:dismissDigest", () => svc()?.dismissDigest() ?? 0);
  // M10: mã xác thực. `otp` là kênh DUY NHẤT trả mã (null khi đang che chia sẻ màn hình); `copyCode` chép trong main, mã không đi qua renderer.
  ctx.handle("inbox:otp", () => svc()?.otpViews() ?? []);
  ctx.handle("inbox:copyCode", (_e, id: unknown) => (isId(id) ? svc()?.copyCode(id) ?? false : false));
  ctx.handle("inbox:open", (_e, id: unknown) => (typeof id === "string" && (FIX.test(id) || isId(id)) ? svc()?.open(id) ?? false : false));
}
