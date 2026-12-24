import { useEffect, useRef, useState } from "react";
import { DUR } from "../design/tokens";

/** Trang cũ mờ đi trong bấy nhiêu ms rồi mới đổi nội dung. Khớp `--ai-dur-instant` của `.scroll.is-leaving` (island.css). */
export const TAB_OUT_MS = DUR.instant;

/**
 * Đổi tab trong khung bung theo nhịp "ra rồi vào": `view` (tab người dùng vừa chọn) đổi thì `page` (trang đang dựng) còn giữ trang cũ
 * thêm TAB_OUT_MS để nó kịp mờ đi (`leaving`), sau đó mới nhận trang mới và CSS cho trang mới mờ hiện (tổng ~200 ms).
 * Bấm dồn dập: hẹn giờ chỉ chạy một lần và luôn nhận tab được chọn SAU CÙNG; bấm về lại tab đang hiện thì hủy, không đổi gì.
 * `live` = khung bung đang hiện sẵn và không giảm chuyển động; ngược lại `page` theo `view` ngay trong cùng lượt dựng (đổi tức thì).
 */
export function useTabSwap<V extends string>(view: V, live: boolean): { page: V; leaving: boolean } {
  const [held, setHeld] = useState(view);
  if (!live && held !== view) setHeld(view);
  const page = live ? held : view;
  const leaving = page !== view;
  const target = useRef(view);
  target.current = view;
  useEffect(() => {
    if (!leaving) return;
    const tm = setTimeout(() => setHeld(target.current), TAB_OUT_MS);
    return () => clearTimeout(tm);
    // `held` trong deps: hẹn giờ vừa đổi trang mà cùng lượt dựng đó người dùng đã bấm tiếp thì `leaving` vẫn true, phải hẹn lại,
    // nếu không trang cũ kẹt ở trạng thái mờ (khung trống) dù dock đã sáng nút mới. `view` không nằm trong deps: bấm dồn không đẩy lùi hẹn.
  }, [leaving, held]);
  return { page, leaving };
}
