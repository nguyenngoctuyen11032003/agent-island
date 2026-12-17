import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

/**
 * Vùng thông báo trực tiếp cho Narrator (11.7): polite cho tin thường, assertive cho việc khẩn (yêu cầu quyền, lỗi).
 * Gắn `<LiveRegion>` MỘT lần ở gốc cửa sổ; nơi khác gọi `useLiveRegion()("Nội dung", "assertive")`.
 * Nội dung được xóa rồi đặt lại để cùng một câu vẫn được đọc lần nữa.
 */
type Politeness = "polite" | "assertive";
const Ctx = createContext<(msg: string, p?: Politeness) => void>(() => {});
export const useLiveRegion = () => useContext(Ctx);

export function LiveRegion({ children }: { children: ReactNode }) {
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = useCallback((msg: string, p: Politeness = "polite") => {
    const set = p === "assertive" ? setAssertive : setPolite;
    set("");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => set(msg), 30);
  }, []);
  return (
    <Ctx.Provider value={say}>
      {children}
      <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{polite}</div>
      <div className="ai-sr" role="alert" aria-live="assertive" aria-atomic="true">{assertive}</div>
    </Ctx.Provider>
  );
}
