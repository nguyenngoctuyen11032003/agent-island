import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PaneSlot } from "./pane-slot";

/** Đưa một hàng đầu mục (ngày, nút làm mới…) lên cùng hàng với đầu trang của khung bung; không có đầu trang thì vẽ tại chỗ. */
export function InVhead({ children }: { children: ReactNode }): ReactNode {
  const slot = useContext(PaneSlot);
  return slot ? createPortal(children, slot) : children;
}
