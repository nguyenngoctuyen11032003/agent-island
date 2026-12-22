import { createContext } from "react";

/** Chỗ đặt công tắc ngăn trên đầu trang của khung bung (Expanded). null = không có đầu trang (test, nhúng riêng): công tắc nằm trong nội dung. */
export const PaneSlot = createContext<HTMLElement | null>(null);
