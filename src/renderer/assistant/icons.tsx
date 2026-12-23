import { Svg } from "../icons";

/* Icon riêng của hàng nút dưới tin nhắn: cùng hệ nét với icons.tsx (viewBox 24, nét tròn, độ dày theo cỡ). */

/** Sao chép: hai tờ chồng nhau (khác tấm kẹp của Clipboard). */
export const CopyIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.6" /><path d="M15.5 5.6A2.4 2.4 0 0 0 13.2 4H6.4A2.4 2.4 0 0 0 4 6.4v6.8a2.4 2.4 0 0 0 1.6 2.3" /></Svg>
);
/** Trả lời lại: vòng xoay hai mũi tên (khác đồng hồ của Lịch sử). */
export const RegenerateIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><path d="M4.5 10.2a8 8 0 0 1 14-3l1.5 1.6M20 4.4v4.4h-4.4" /><path d="M19.5 13.8a8 8 0 0 1-14 3L4 15.2M4 19.6v-4.4h4.4" /></Svg>
);
