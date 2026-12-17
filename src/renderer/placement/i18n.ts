import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../i18n";

/** Chuỗi riêng của vùng "vị trí island" (vi + en). Biến {n}… chèn bằng fmt. Người tích hợp có thể đưa vào i18n chung sau; trước đó dùng makeTl/usePl. */
export const dict = {
  vi: {
    title: "Vị trí island",
    intro: "Chọn màn hình, căn lề và độ lệch của island. Thay đổi áp dụng ngay.",
    loading: "Đang tải danh sách màn hình…",
    loadError: "Không lấy được danh sách màn hình. Island vẫn nằm ở màn hình chính.",
    retry: "Thử lại",
    display: "Màn hình",
    displayDesc: "Island hiện trên màn hình nào.",
    optPrimary: "Màn hình chính",
    optCursor: "Màn hình đang dùng chuột",
    screenN: "Màn hình {n}",
    primaryTag: "chính",
    internalTag: "tích hợp",
    missing: "Màn hình đã chọn đang không cắm. Island tạm nằm ở màn hình chính và sẽ quay lại khi bạn cắm lại.",
    align: "Căn lề",
    alignDesc: "Vị trí ngang của island trên mép trên màn hình.",
    alignCenter: "Giữa",
    alignLeft: "Trái",
    alignRight: "Phải",
    offsetX: "Lệch ngang",
    offsetXDesc: "Dịch sang phải (số dương) hoặc sang trái (số âm).",
    offsetY: "Hạ thấp",
    offsetYDesc: "Hạ island xuống khỏi mép trên màn hình.",
    px: "{n} px",
    avoidNotch: "Né webcam / notch",
    avoidNotchDesc: "Hạ island thấp hơn một chút để không che webcam hay notch. Chỉ có tác dụng trên màn hình tích hợp của laptop và khi căn giữa.",
    avoidNotchIdle: "Màn hình hoặc căn lề đang chọn không cần né nên tùy chọn này chưa có tác dụng.",
    push: "Đẩy cửa sổ xuống",
    pushDesc: "Chừa một dải ở mép trên để cửa sổ khác không bị island che. Chưa dùng được trong bản này.",
    pushOff: "Chưa khả dụng",
    reset: "Đặt lại vị trí",
    previewTitle: "Xem trước",
    previewAria: "Bản đồ màn hình: island ở màn hình {n}, căn {align}, cách mép trên {y} px.",
    previewNone: "Chưa tính được vị trí xem trước.",
    legendIsland: "Island",
    legendHot: "Vùng nóng",
    scale: "{pct}%",
    resolution: "{w}×{h}",
  },
  en: {
    title: "Island position",
    intro: "Choose the display, alignment and offset of the island. Changes apply immediately.",
    loading: "Loading displays…",
    loadError: "Could not read the display list. The island stays on the primary display.",
    retry: "Retry",
    display: "Display",
    displayDesc: "Which display the island appears on.",
    optPrimary: "Primary display",
    optCursor: "Display with the mouse",
    screenN: "Display {n}",
    primaryTag: "primary",
    internalTag: "built-in",
    missing: "The selected display is not connected. The island is temporarily on the primary display and returns when you plug it back in.",
    align: "Alignment",
    alignDesc: "Horizontal position of the island along the top edge.",
    alignCenter: "Center",
    alignLeft: "Left",
    alignRight: "Right",
    offsetX: "Horizontal offset",
    offsetXDesc: "Shift right (positive) or left (negative).",
    offsetY: "Lower by",
    offsetYDesc: "Move the island down from the top edge of the display.",
    px: "{n} px",
    avoidNotch: "Avoid webcam / notch",
    avoidNotchDesc: "Lowers the island a little so it does not cover the webcam or notch. Only applies to a laptop's built-in display with centered alignment.",
    avoidNotchIdle: "The selected display or alignment does not need this, so the option has no effect yet.",
    push: "Push windows down",
    pushDesc: "Reserves a strip at the top so other windows are not covered by the island. Not available in this version.",
    pushOff: "Not available",
    reset: "Reset position",
    previewTitle: "Preview",
    previewAria: "Display map: island on display {n}, aligned {align}, {y} px below the top edge.",
    previewNone: "Preview position is not available yet.",
    legendIsland: "Island",
    legendHot: "Hot zone",
    scale: "{pct}%",
    resolution: "{w}×{h}",
  },
} as const;

export type PlKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: PlKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra thẳng từ dict: chạy được ngoài React và trước khi namespace được đăng ký vào i18n chung. */
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}

export function usePl(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}
