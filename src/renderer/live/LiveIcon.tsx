import { createElement, useMemo, type ReactNode } from "react";
import type { LaIcon, LaKind } from "../../core/m9-types";
import { Icon, snapSize, strokeFor } from "../icons";
import { iconNameFor, parseSafeSvg, type SvgNode } from "./model";

/** Dựng phần tử React từ cây đã lọc (`createElement`, KHÔNG innerHTML). Thẻ/thuộc tính đã nằm trong danh sách trắng ở model.ts. */
export function renderSvgNode(n: SvgNode, key: string | number = 0): ReactNode {
  return createElement(n.tag, { key, ...n.attrs }, ...n.children.map((c, i) => renderSvgNode(c, i)));
}

/** Icon của một activity: tên trong bộ icon island, hoặc SVG đã lọc ở main (phân tích lại an toàn ở đây). Sai/lạ → icon mặc định theo loại. */
export function LiveIcon({ icon, kind, size = 18 }: { icon?: LaIcon; kind: LaKind; size?: number }) {
  const tree = useMemo(() => (icon && "svg" in icon ? parseSafeSvg(icon.svg) : null), [icon]);
  if (tree) {
    // Gốc <svg>: ép kích thước và ẩn khỏi trình đọc màn hình; viewBox lấy từ dữ liệu nếu hợp lệ.
    const root = createElement("svg", { className: "lva-svg", width: snapSize(size), height: snapSize(size), viewBox: tree.attrs.viewBox ?? "0 0 24 24", fill: tree.attrs.fill ?? "none", stroke: tree.attrs.stroke ?? "currentColor", strokeWidth: tree.attrs.strokeWidth ?? strokeFor(snapSize(size)), strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, focusable: false }, ...tree.children.map((c, i) => renderSvgNode(c, i)));
    return <span className="lva-icon">{root}</span>;
  }
  return <span className="lva-icon"><Icon name={iconNameFor(icon, kind)} size={size} /></span>;
}
