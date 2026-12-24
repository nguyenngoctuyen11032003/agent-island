// AG-04: yêu cầu quyền đang chờ luôn nhìn thấy, dù đang ở tab nào. Chỉ hiện khi KHÔNG có thẻ quyền nào trong khung nhìn;
// nằm ở đầu trang (đầu trang chật thì xuống hàng riêng) hoặc phủ lên đầu vùng trang, không đẩy gì. Chỉ dẫn đường, không có nút quyết định.
import { useEffect, useState, type RefObject } from "react";
import type { PermissionView, SessionView } from "../core/types";
import { Icon } from "./icons";
import { useTq } from "./permq/i18n";
import { sortQueue } from "./permq/model";

/** Phần thẻ phải thấy được (px hoặc tỉ lệ) mới coi là "đang thấy". */
const SEEN_PX = 80;

/** true = đang có yêu cầu mà không thẻ quyền nào thấy được trong `root`. */
export function useCardOffscreen(root: RefObject<HTMLElement | null>, pending: number): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!pending || !el || typeof IntersectionObserver === "undefined") { setOff(false); return; }
    const seen = new Map<Element, boolean>();
    const judge = () => setOff(![...seen.values()].some(Boolean));
    const io = new IntersectionObserver((list) => {
      for (const e of list) if (seen.has(e.target)) seen.set(e.target, e.isIntersecting && (e.intersectionRatio >= 0.6 || e.intersectionRect.height >= SEEN_PX));
      judge();
    }, { root: el, threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    const scan = () => {
      const now = new Set(el.querySelectorAll(".perm"));
      for (const n of seen.keys()) if (!now.has(n)) { io.unobserve(n); seen.delete(n); }
      for (const n of now) if (!seen.has(n)) { seen.set(n, false); io.observe(n); }
      if (!now.size) judge(); // có thẻ mới thì chờ IntersectionObserver trả lời, khỏi nháy
    };
    const mo = new MutationObserver(scan);
    mo.observe(el, { childList: true, subtree: true });
    scan();
    return () => { mo.disconnect(); io.disconnect(); };
  }, [root, pending > 0]);
  return off && pending > 0;
}

export function PermChip({ perms, sessions, onView }: { perms: PermissionView[]; sessions: SessionView[]; onView(): void }) {
  const { t: tq } = useTq();
  const first = sortQueue(perms)[0];
  if (!first) return null;
  const name = sessions.find((s) => s.id === first.sessionId)?.displayName ?? tq("sessionUnknown");
  const say = (who: string) => first.questions ? tq("bannerAsk", { name: who }) : tq("bannerPerm", { name: who, tool: first.tool });
  const full = say(name);
  return (
    <button type="button" className="pq-chip" title={full} aria-label={`${full}. ${tq("bannerView")}`} onClick={onView}>
      <Icon name="warn" size={12} />
      {/* Hai mảnh để tên phiên dài co trước, phần "xin quyền …" còn đọc được (mẫu câu vi/en đều mở đầu bằng {name}). Câu đầy đủ ở title. */}
      <span className="pq-chip-text"><span className="pq-chip-name" data-gap-ok="một câu liền, tách hai mảnh chỉ để rút gọn tên trước" data-clip-ok="tên phiên dài: câu đầy đủ vẫn ở title">{name}</span><span className="pq-chip-ask" data-clip-ok="câu đầy đủ vẫn ở title">{say("")}</span></span>
      {perms.length > 1 && <b className="pq-chip-more">+{perms.length - 1}</b>}
      <span className="pq-chip-go">{tq("bannerView")}</span>
    </button>
  );
}
