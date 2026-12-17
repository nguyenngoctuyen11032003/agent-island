import { useEffect, useLayoutEffect, useState } from "react";
import { useReducedMotion } from "motion/react";

/** useLayoutEffect trên trình duyệt, useEffect khi dựng chuỗi phía máy chủ (tránh cảnh báo SSR). */
export const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Đọc `html[data-motion]`: "reduced" → true, "full" → false, khác → undefined (theo hệ thống). */
export function motionAttr(): boolean | undefined {
  if (typeof document === "undefined") return undefined;
  const v = document.documentElement.getAttribute("data-motion");
  return v === "reduced" ? true : v === "full" ? false : undefined;
}

/**
 * Giảm chuyển động? Thứ tự: prop `override` → `html[data-motion]` (cài đặt riêng của app) → `prefers-reduced-motion` của hệ thống.
 * Theo dõi đổi thuộc tính lúc chạy (người dùng đổi cài đặt không cần tải lại).
 */
export function useReducedPref(override?: boolean): boolean {
  const system = !!useReducedMotion();
  const [attr, setAttr] = useState<boolean | undefined>(motionAttr);
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    setAttr(motionAttr());
    const mo = new MutationObserver(() => setAttr(motionAttr()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => mo.disconnect();
  }, []);
  return override ?? attr ?? system;
}
