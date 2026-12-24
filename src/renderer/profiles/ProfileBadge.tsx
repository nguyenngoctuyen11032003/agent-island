import type { ProfileSnapshot } from "../../core/profile-types";
import { Icon } from "../icons";
import { useTp } from "./i18n";
import { badgeModel } from "./model";
import { useProfile, warmProfileList } from "./useProfile";

export interface ProfileBadgeProps {
  /** Island đang mở rộng: hồ sơ Bình thường cũng hiện icon. Thu gọn: ẩn khi Bình thường và không có lớp phủ. */
  expanded?: boolean;
  /** Bấm vào để mở ProfilePopover. Không truyền → chỉ là chỉ báo, không phải nút. */
  onClick?(): void;
  /** Popover đang mở (aria-expanded). */
  open?: boolean;
  className?: string;
}

/** Icon hồ sơ rất nhỏ cho viên thuốc/island thu gọn; chấm nhỏ khi có lớp phủ (pin yếu, chia sẻ riêng tư). Thuần: nhận snapshot qua props. */
export function ProfileBadgeView({ snap, expanded = false, onClick, open, className }: ProfileBadgeProps & { snap: ProfileSnapshot | null | undefined }) {
  const { t } = useTp();
  const m = badgeModel(snap, expanded, t);
  if (!m.visible) return null;
  const cls = `prf-badge${m.manual ? " manual" : ""}${className ? ` ${className}` : ""}`;
  const inner = (
    <>
      <Icon name={m.icon} size={14} />
      {m.dot && <i className="prf-badge-dot" aria-hidden="true" />}
    </>
  );
  if (!onClick) return <span className={cls} role="img" aria-label={m.label} title={m.label}>{inner}</span>;
  return (
    <button type="button" className={`${cls} btn-like`} aria-label={m.label} title={m.label} aria-haspopup="dialog" aria-expanded={open ?? false} onClick={onClick} onPointerEnter={warmProfileList} onFocus={warmProfileList}>
      {inner}
    </button>
  );
}

/** Bản nối sẵn: tự đọc profile:state và theo dõi "profile:changed". Chưa tải/lỗi → không dựng gì (huy hiệu không được làm rối viên thuốc). */
export function ProfileBadge(props: ProfileBadgeProps) {
  const { snap } = useProfile();
  return <ProfileBadgeView snap={snap} {...props} />;
}
