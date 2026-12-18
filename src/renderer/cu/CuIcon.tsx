// Icon riêng của trang "Điều khiển máy" (mũi tên con trỏ trong khung màn hình); không có trong icons.tsx.
export function CuIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" shapeRendering="geometricPrecision">
      <rect x="3" y="4" width="18" height="13" rx="3" />
      <path d="M9 20.5h6M12 17v3.5" />
      <path d="m9.5 8.5 5.2 2.2-2.2.9-.9 2.2Z" fill="currentColor" stroke="none" />
    </svg>
  );
}
