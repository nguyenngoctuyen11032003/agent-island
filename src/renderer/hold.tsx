// "Giữ yên khi đang trỏ" (AG-02/AG-06): thứ người dùng sắp bấm không được xê dịch hay đổi nghĩa dưới con trỏ.
import { Children, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { keepWhileHeld } from "../core/held-rows";
import { lockPerms } from "./permq/arm";

export interface HoverBind {
  onPointerEnter(e: { currentTarget: EventTarget }): void;
  onPointerLeave(): void;
  onFocus(e: FocusEvent): void;
  onBlur(e: FocusEvent): void;
}

/** Con trỏ hoặc tiêu điểm BÀN PHÍM đang ở trong phần tử gắn `bind`. */
export function useHover(): [boolean, HoverBind] {
  const [over, setOver] = useState(false);
  const [keys, setKeys] = useState(false);
  // Phần tử đang giữ. Bị gỡ khỏi trang (thẻ vừa trả lời, hàng vừa mở chi tiết) thì React không gửi pointerleave/blur: tự thả sau mỗi lần commit.
  const at = useRef<{ over: Node | null; keys: Node | null }>({ over: null, keys: null });
  useLayoutEffect(() => {
    const { over: o, keys: k } = at.current;
    if (over && o && !o.isConnected) setOver(false);
    if (keys && k && (!k.isConnected || !k.contains(k.ownerDocument!.activeElement))) setKeys(false);
  });
  // Chuột rời hẳn cửa sổ island: Windows không gửi mouseleave, main báo.
  useEffect(() => window.island?.onPointerOut?.(() => setOver(false)), []);
  const [bind] = useState<HoverBind>(() => ({
    onPointerEnter: (e) => { at.current.over = e.currentTarget as Node; setOver(true); },
    onPointerLeave: () => setOver(false),
    onFocus: (e) => { if ((e.target as Element).matches?.(":focus-visible")) { at.current.keys = e.currentTarget as Node; setKeys(true); } },
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKeys(false); },
  }));
  return [over || keys, bind];
}

/**
 * Danh sách `live` được giữ nguyên trong lúc trỏ (luật: core/held-rows.ts keepWhileHeld). `overList`: đang trỏ vào thứ nằm DƯỚI khối này
 * (mục mới cũng chờ); `overSelf`: đang trỏ vào chính khối (chỉ giữ khi đã có mục: yêu cầu đầu tiên vẫn hiện ngay).
 */
export function useHeld<T extends { id: number | string }>(live: readonly T[], overList: boolean, overSelf = false): readonly T[] {
  const last = useRef(live);
  const held = overList || (overSelf && last.current.length > 0);
  const shown = keepWhileHeld(held ? last.current : null, live);
  const before = last.current;
  last.current = shown;
  // Thả ra mà thành phần đổi: thẻ vừa chen vào chỗ con trỏ đang đi tới thì chưa nhận bấm ngay.
  const was = useRef(held);
  useLayoutEffect(() => {
    if (was.current && !held && (before.length !== shown.length || before.some((x, i) => x.id !== shown[i]!.id))) lockPerms();
    was.current = held;
  });
  return shown;
}

/** Khối phía trên danh sách: trong lúc giữ thì không co lại (thẻ được trả lời ở nơi khác không kéo hàng lên dưới con trỏ). */
export function HeldRegion({ held, children }: { held: boolean; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const min = held ? height.current : 0;
  useLayoutEffect(() => { if (!held) height.current = ref.current?.offsetHeight ?? 0; });
  // Không có gì (kể cả mảng rỗng) thì không dựng ô: ô rỗng vẫn ăn một khoảng `gap` của cột flex.
  return min || Children.toArray(children).length ? <div ref={ref} style={min ? { minHeight: min } : undefined}>{children}</div> : null;
}
