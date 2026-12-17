// Biểu tượng riêng của roster (icons.tsx lõi là file chung, không thêm vào đó). Quy cách: viewBox 24, nét 1.75, đầu bo tròn.
// Hình khác nhau theo ý nghĩa để KHÔNG chỉ dựa vào màu: khiên = quyền, dấu hỏi = câu hỏi, tài liệu = kế hoạch, bong bóng = bổ sung thông tin.
import type { ReactElement } from "react";

export type RosterIconName = "permission" | "question" | "plan" | "input" | "error" | "preparing" | "running" | "done" | "failed" | "silent";

const P: Record<RosterIconName, ReactElement> = {
  permission: <><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6Z" /><path d="M12 8.5v4.2M12 15.6h.01" /></>,
  question: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.4a2.6 2.6 0 1 1 3.7 2.3c-.8.4-1.2 1-1.2 1.8M12 16.6h.01" /></>,
  plan: <><path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" /><path d="M14 3v4h4M9 12h6M9 15.5h6M9 8.5h2" /></>,
  input: <><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></>,
  error: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>,
  preparing: <><circle cx="12" cy="12" r="8.5" strokeDasharray="2.4 3.1" /><path d="M12 8v4.2l2.6 1.6" /></>,
  running: <><path d="M20.5 12a8.5 8.5 0 1 1-4.1-7.3" /><path d="m10 9 5 3-5 3Z" /></>,
  done: <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.6 2.6L16 9.4" /></>,
  failed: <><path d="M12 3.5 21.5 20h-19Z" /><path d="M12 10v4M12 17h.01" /></>,
  silent: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5h4l-4 5h4" /></>,
};

export function RosterIcon({ name, size = 16 }: { name: RosterIconName; size?: number }) {
  return (
    <svg className={`ros-ic ros-ic-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" shapeRendering="geometricPrecision">{P[name]}</svg>
  );
}

export const ROSTER_ICON_NAMES = Object.keys(P) as RosterIconName[];
