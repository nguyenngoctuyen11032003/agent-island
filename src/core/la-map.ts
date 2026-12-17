/**
 * Ánh xạ LiveActivity → thứ trọng tài/renderer dùng. Thuần, không ném.
 *  - priority: low→1, normal→2, high→3. KHÔNG BAO GIỜ 4 (mức khẩn của hệ thống).
 *  - class luôn "normal": plugin không bao giờ tự nhận cuộc gọi/báo thức/lỗi hệ thống, nên không được hưởng đặc quyền "việc khẩn".
 *  - persistent:false + expiresAt: hết hạn là tự biến mất.
 */
import type { Activity } from "./activity";
import type { LaActivityView, LiveActivity } from "./m9-types";
import { cleanText } from "./la-text";

export const LA_MODULE_ID = "liveactivity";
export const LA_FALLBACK_ICON = "activity";
export const LA_MASK = "****";

const PRIORITY: Record<LiveActivity["priority"], 1 | 2 | 3> = { low: 1, normal: 2, high: 3 };

export function toActivity(a: LiveActivity): Omit<Activity, "moduleId" | "createdAt"> & { createdAt?: number } {
  const sub = a.subtitle ?? (a.kind === "list" && a.items ? `${a.items.length} mục` : undefined);
  return {
    key: `la:${a.source}:${a.id}`,
    priority: PRIORITY[a.priority] ?? 2,
    persistent: false,
    expiresAt: a.expiresAt,
    createdAt: a.createdAt,
    class: "normal",
    summary: {
      icon: a.icon && "name" in a.icon ? a.icon.name : LA_FALLBACK_ICON,
      text: a.title,
      ...(sub !== undefined ? { sub } : {}),
      tone: a.tone,
      ...(a.endsAt !== undefined ? { countdownTo: a.endsAt } : {}),
      ...(a.progress !== undefined ? { progress: a.progress } : {}),
    },
    data: a,
  };
}

export function toView(a: LiveActivity, sourceName: string): LaActivityView {
  const name = cleanText(typeof sourceName === "string" ? sourceName : "") || a.source;
  return { ...a, sourceName: name };
}

/** Che nội dung riêng tư (khi chia sẻ màn hình): title/subtitle/items/nhãn nút → "****", bỏ icon SVG. Public → trả nguyên. */
export function maskPrivate(v: LaActivityView): LaActivityView {
  if (v.privacy !== "private") return v;
  const { icon, subtitle, items, ...rest } = v;
  return {
    ...rest,
    title: LA_MASK,
    ...(subtitle !== undefined ? { subtitle: LA_MASK } : {}),
    ...(icon && "name" in icon ? { icon } : {}),
    ...(items ? { items: items.map((i) => (i.value !== undefined ? { label: LA_MASK, value: LA_MASK } : { label: LA_MASK })) } : {}),
    actions: v.actions.map((x) => ({ id: x.id, label: LA_MASK })),
  };
}
