// Điểm vào của vùng roster (huy hiệu + bảng điểm danh agent, gồm subagent). Người tích hợp import từ đây (xem NOTES/agent-roster.md).
export { RosterBadge, RosterBadgeView, RunningRing, CountRing, type RingKind, useRosterAnnouncer, POLITE_GAP_MS, type RosterBadgeProps } from "./RosterBadge";
export { RosterPanel, RosterPanelView, type RosterPanelProps } from "./RosterPanel";
export { RosterIcon, ROSTER_ICON_NAMES, type RosterIconName } from "./icons";
export { DICT as ROSTER_DICT, fmt as rosterFmt, makeRt, useRt, type Rt, type RosterKey } from "./i18n";
export { announce, ariaOf, badgeFromBoard, badgeModel, iconOfReason, iconOfState, pickRoster, reasonText, sanitizeRoster, shownCount, type Announcement, type BadgeChip, type BadgeModel } from "./model";
export { useRoster } from "./useRoster";
