import type React from "react";
import { snapSize, strokeFor } from "../icons";

/* Icon riêng của Điều khiển nhanh: cùng hệ nét với icons.tsx (viewBox 24, nét tròn, độ dày theo cỡ). */
function Svg({ size, children, label }: { size: number; children: React.ReactNode; label?: string }) {
  const px = snapSize(size);
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(px)} strokeLinecap="round" strokeLinejoin="round"
      shapeRendering="geometricPrecision" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      {children}
    </svg>
  );
}

export const WifiIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M2.5 9a14 14 0 0 1 19 0" /><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><circle cx="12" cy="19.3" r=".9" fill="currentColor" stroke="none" /></Svg>
);
export const WifiOffIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M2.5 9a14 14 0 0 1 4.3-2.7M11 4.8a14 14 0 0 1 10.5 4.2" /><path d="M8.7 16a5 5 0 0 1 6.6 0" /><path d="m4 4 16 16" /></Svg>
);
export const BluetoothIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="m7 7.5 10 9-5 4.5V3l5 4.5-10 9" /></Svg>
);
export const SpeakerIcon = ({ size = 18, level = 2 }: { size?: number; level?: 0 | 1 | 2 }) => (
  <Svg size={size}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" />
    {level >= 1 && <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5" />}
    {level >= 2 && <path d="M18 7a7 7 0 0 1 0 10" />}
  </Svg>
);
export const SpeakerMuteIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" /><path d="m16 10 4 4m0-4-4 4" /></Svg>
);
export const LockIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size}><rect x="5.5" y="10.5" width="13" height="9" rx="2.2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></Svg>
);
export const ChevIcon = ({ size = 14 }: { size?: number }) => (<Svg size={size}><path d="m9 6 6 6-6 6" /></Svg>);
export const ExternalIcon = ({ size = 13 }: { size?: number }) => (<Svg size={size}><path d="M14 5h5v5M19 5l-8 8M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V8.5A1.5 1.5 0 0 1 6.5 7H10" /></Svg>);
export const FlipIcon = ({ size = 16 }: { size?: number }) => (<Svg size={size}><path d="M12 3v18" strokeDasharray="2 2.5" /><path d="M9 7 4 12l5 5Z" /><path d="m15 7 5 5-5 5Z" /></Svg>);
export const ControlsTabIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2.4" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="3.75" /><path d="M5 17h14" /><circle cx="15" cy="17" r="2.3" /></Svg>
);
export const MirrorTabIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><rect x="3" y="6" width="13" height="12" rx="3" /><path d="m16 10.5 4.5-2.5v8L16 13.5" /></Svg>
);

/** Vạch sóng Wi-Fi (0–4), vạch tắt mờ đi. */
export function SignalBars({ bars, label }: { bars: number; label: string }) {
  return (
    <svg className="ctl-bars" width="16" height="12" viewBox="0 0 16 12" role="img" aria-label={label}>
      {[0, 1, 2, 3].map((i) => <rect key={i} x={i * 4} y={9 - i * 3} width="2.6" height={3 + i * 3} rx="1" className={i < bars ? "on" : ""} />)}
    </svg>
  );
}
