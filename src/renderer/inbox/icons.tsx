import { Icon, snapSize, strokeFor } from "../icons";

// Icon riêng của Hộp thư (icons.tsx chưa có): cùng lưới 24, nét theo strokeFor, đầu nét bo tròn như bộ có sẵn. Tự vẽ.
function Svg({ size, children }: { size: number; children: React.ReactNode }) {
  const px = snapSize(size);
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(px)} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" shapeRendering="geometricPrecision">
      {children}
    </svg>
  );
}

export const SearchIcon = ({ size = 14 }: { size?: number }) => <Icon name="search" size={size} />;

/** Phong bì (thư điện tử). */
export const MailIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><rect x="3.5" y="5.5" width="17" height="13" rx="3" /><path d="m4.5 8 7.5 5.5L19.5 8" /></Svg>
);
