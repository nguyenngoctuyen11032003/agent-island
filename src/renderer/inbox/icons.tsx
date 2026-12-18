import { snapSize, strokeFor } from "../icons";

// Icon riêng của Hộp thư (icons.tsx chưa có): cùng lưới 24, nét theo strokeFor, đầu nét bo tròn như bộ có sẵn. Tự vẽ.
function Svg({ size, children }: { size: number; children: React.ReactNode }) {
  const px = snapSize(size);
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(px)} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" shapeRendering="geometricPrecision">
      {children}
    </svg>
  );
}

/** Khay hộp thư (icon tab trên dock). */
export const InboxIcon = ({ size = 18 }: { size: number }) => (
  <Svg size={size}><path d="M4 13.5 6.2 6.6A2 2 0 0 1 8.1 5.2h7.8a2 2 0 0 1 1.9 1.4L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20" /></Svg>
);

export const SearchIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 4.5 4.5" /></Svg>
);

/** Phong bì (thư điện tử). */
export const MailIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><rect x="3.5" y="5.5" width="17" height="13" rx="3" /><path d="m4.5 8 7.5 5.5L19.5 8" /></Svg>
);
