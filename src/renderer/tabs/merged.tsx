import { useContext, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { useT, type Key } from "../i18n";
import type { IslandTabProps } from "../tabs-registry";
import { PaneSlot } from "./pane-slot";

/** Một ngăn của nút gộp: nhãn trên công tắc và thành phần hiển thị. */
export interface MergedPane { id: string; label: Key; Component: ComponentType<IslandTabProps>; enabled?(p: IslandTabProps): boolean; hasItems?(p: IslandTabProps): boolean }

/**
 * Nút dock gộp (dock-smart.ts MERGED_INTO): MỘT nút chứa nhiều ngăn có công tắc `.seg`, thay cho hai nút trùng chức năng.
 * Ngăn mở đầu tiên: ngăn đang có nội dung (hasItems) nếu có, không thì ngăn đầu tiên. Chỉ hiện công tắc khi có từ 2 ngăn trở lên bật.
 * Ngăn không đang xem không được dựng, nên không tốn thêm tài nguyên.
 */
export function mergedTab(panes: readonly MergedPane[]): ComponentType<IslandTabProps> {
  return function Merged(p: IslandTabProps) {
    const t = useT();
    const live = panes.filter((x) => x.enabled?.(p) !== false);
    const list = live.length ? live : panes.slice(0, 1);
    const [pick, setPick] = useState<string | null>(null);
    const first = list.find((x) => x.hasItems?.(p))?.id ?? list[0]!.id;
    const init = useRef<string>(first);
    const cur = list.find((x) => x.id === pick) ?? list.find((x) => x.id === init.current) ?? list[0]!;
    const Body = cur.Component;
    // Có đầu trang thì công tắc nằm ở đó (thay cho tên trang), không tốn thêm một hàng trong nội dung.
    const slot = useContext(PaneSlot);
    const seg = list.length > 1 ? (
      <div className="seg" role="group" style={slot ? undefined : { marginBottom: 8 }}>
        {list.map((x) => <button key={x.id} type="button" className={x.id === cur.id ? "on" : ""} aria-pressed={x.id === cur.id} onClick={() => setPick(x.id)}>{t(x.label)}</button>)}
      </div>
    ) : null;
    return (
      <>
        {seg && slot ? createPortal(seg, slot) : seg}
        <Body {...p} />
      </>
    );
  };
}
