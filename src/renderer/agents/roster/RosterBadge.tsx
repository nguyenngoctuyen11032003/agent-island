import { useEffect, useRef, useState } from "react";
import type { AgentRoster } from "../../../core/agent-roster";
import type { AgentBoard } from "../../../core/agent-board";
import { RosterIcon } from "./icons";
import { useRt, type Rt } from "./i18n";
import { announce, badgeFromBoard, badgeModel, mergeNeeds, shownCount, type BadgeChip, type BadgeModel } from "./model";

/** Huy hiệu cho viên thuốc: số agent theo trạng thái (gồm subagent). Cần bạn nổi bật; mọi chip đều có số + hình riêng, không chỉ màu. */
export interface RosterBadgeProps {
  roster: AgentRoster;
  /** Bảng theo phiên: có thì huy hiệu đếm theo PHIÊN chính (agent phụ không cộng thêm). */
  board?: AgentBoard;
  /** "pill": nhỏ gọn trên viên thuốc; "inline": cỡ lớn hơn trong bảng. */
  variant?: "pill" | "inline";
  /** Ẩn nhóm "đã xong" (viên thuốc rất hẹp). */
  hideDone?: boolean;
  /** Tắt vùng đọc tự động (khi một huy hiệu khác trong cùng cửa sổ đã đọc rồi). */
  silent?: boolean;
  /** Viên thuốc: mỗi chip là một phần tử riêng (xem RosterBadgeParts). */
  split?: boolean;
  className?: string;
}

export function Chip({ c }: { c: BadgeChip }) {
  // Đang chạy: luôn là vòng tròn có số (cùng hình với bong bóng tách đôi), không kèm nền viên.
  if (c.kind === "running") return <span className="ros-run" title={c.label} data-kind={c.kind}><RunningRing count={c.count} compact /></span>;
  if (c.kind === "done" || c.kind === "idle") return <span className="ros-run" title={c.label} data-kind={c.kind}><CountRing kind={c.kind} count={c.count} compact /></span>;
  return (
    <span className={`ros-chip ros-k-${c.kind}${c.reason ? ` ros-r-${c.reason}` : ""}`} title={c.label} data-kind={c.kind} data-reason={c.reason}>
      <RosterIcon name={c.icon} size={14} />
      <b className="ros-n">{shownCount(c.count)}</b>
    </span>
  );
}

/**
 * Số agent đang chạy, dùng cho MỌI chỗ có đếm (viên thuốc, bong bóng, bảng): con số nằm GIỮA vòng tiến trình, vòng ôm sát mép bong bóng nên không có viên nền lồng trong hình tròn.
 * Chữ màu trung tính, chỉ cung xoay mang màu nhấn. Nhãn đọc do nút bọc ngoài (BubblePair) đảm nhiệm.
 */
export function RunningRing({ count, compact = false }: { count: number; compact?: boolean }) {
  return <CountRing kind="running" count={count} compact={compact} />;
}

/**
 * Một họ vòng đếm cho ba trạng thái, khác nhau ở HÌNH chứ không chỉ ở màu:
 * đang chạy = cung xoay; đã xong = vòng khép kín có dấu tích ở góc; chưa giao việc = vòng nét đứt.
 */
export type RingKind = "running" | "done" | "idle";
export function CountRing({ kind, count, compact = false }: { kind: RingKind; count: number; compact?: boolean }) {
  const text = shownCount(count);
  return (
    <span className={`ros-ring${kind === "done" ? " is-done" : kind === "idle" ? " is-idle" : ""}${compact ? " is-compact" : ""}`} data-len={text.length} data-overlap-ok="own:số nằm giữa vòng tiến trình" data-edge-ok="own:vòng ôm sát mép bong bóng tròn" aria-hidden="true">
      {kind === "running" && <>
        <svg viewBox="0 0 32 32" focusable="false"><circle className="ros-ring-track" cx="16" cy="16" r="14.5" /></svg>
        <svg viewBox="0 0 32 32" focusable="false" className="ros-arc"><circle cx="16" cy="16" r="14.5" pathLength={100} strokeDasharray="28 72" /></svg>
      </>}
      {kind === "done" && <svg viewBox="0 0 32 32" focusable="false"><circle cx="16" cy="16" r="14.5" pathLength={100} strokeDasharray="83 17" strokeDashoffset={4} /><path d="m23.6 5.9 2 2 3.6-3.9" /></svg>}
      {kind === "idle" && <svg viewBox="0 0 32 32" focusable="false"><circle cx="16" cy="16" r="14.5" pathLength={100} strokeDasharray="4.5 8" /></svg>}
      <b className="ros-n">{text}</b>
    </span>
  );
}

/** Thành phần thuần (không hook): để test dựng thẳng bằng react-dom/server. */
export function RosterBadgeView({ model, variant = "pill", hideDone, className, live }: { model: BadgeModel; variant?: "pill" | "inline"; hideDone?: boolean; className?: string; live?: { polite: string; assertive: string } }) {
  const shown = hideDone ? model.chips.filter((c) => c.kind !== "done") : model.chips;
  const chips = variant === "pill" ? mergeNeeds(shown) : shown;
  return (
    <span className={`ros-badge ros-${variant}${model.attention ? " is-attn" : ""}${className ? ` ${className}` : ""}`} role="group" aria-label={model.aria} data-active={model.active}
      data-end={chips.length > 1 && /^(running|done|idle)$/.test(chips[chips.length - 1]!.kind) ? "ring" : undefined}>
      {chips.length === 0 ? <span className="ros-none" aria-hidden="true">0</span> : chips.map((c) => <Chip key={c.id} c={c} />)}
      {live && <>
        <span className="ros-sr" role="status" aria-live="polite" aria-atomic="true">{live.polite}</span>
        <span className="ros-sr" role="alert" aria-live="assertive" aria-atomic="true">{live.assertive}</span>
      </>}
    </span>
  );
}

/**
 * Trên viên thuốc: mỗi chip là một phần tử riêng của hàng nên hai chip đứng được ở hai đầu viên và khe giữa chúng bằng mọi khe khác.
 * Khóa theo vị trí để vùng đọc (nằm ở phần đầu) không bị dựng lại khi chip đổi.
 */
export function RosterBadgeParts({ model, live }: { model: BadgeModel; live?: { polite: string; assertive: string } }) {
  const chips = mergeNeeds(model.chips);
  if (!chips.length) return <RosterBadgeView model={model} variant="pill" live={live} />;
  return <>{chips.map((c, i) => <RosterBadgeView key={i} model={{ ...model, chips: [c], attention: c.kind === "needs", aria: c.label }} variant="pill" live={i === 0 ? live : undefined} />)}</>;
}

/**
 * Theo dõi roster và trả câu cần đọc: assertive NGAY khi có đơn vị MỚI cần bạn; polite khi số đổi (gộp, tối đa một câu / `POLITE_GAP_MS`
 * để 10 subagent nối nhau không làm Narrator đọc liên tục). Xóa rồi đặt lại để cùng một câu vẫn được đọc lần nữa.
 */
export const POLITE_GAP_MS = 1500;
export function useRosterAnnouncer(roster: AgentRoster, rt: Rt, enabled = true): { polite: string; assertive: string } {
  const prev = useRef<AgentRoster | undefined>(undefined);
  const lastPolite = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [live, setLive] = useState({ polite: "", assertive: "" });
  useEffect(() => {
    if (!enabled) { prev.current = roster; return; }
    const a = announce(prev.current, roster, rt);
    prev.current = roster;
    if (a.assertive) { setLive((l) => ({ ...l, assertive: "" })); setTimeout(() => setLive((l) => ({ ...l, assertive: a.assertive! })), 30); }
    if (a.polite) {
      const wait = Math.max(0, lastPolite.current + POLITE_GAP_MS - Date.now());
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { lastPolite.current = Date.now(); setLive((l) => ({ ...l, polite: "" })); setTimeout(() => setLive((l) => ({ ...l, polite: a.polite! })), 30); }, wait);
    }
  }, [roster, rt, enabled]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return live;
}

export function RosterBadge({ roster, board, variant = "pill", hideDone, silent, split, className }: RosterBadgeProps) {
  const { rt } = useRt();
  const model = board ? badgeFromBoard(board, rt) : badgeModel(roster, rt);
  const live = useRosterAnnouncer(roster, rt, !silent);
  if (split) return <RosterBadgeParts model={model} live={silent ? undefined : live} />;
  return <RosterBadgeView model={model} variant={variant} hideDone={hideDone} className={className} live={silent ? undefined : live} />;
}
