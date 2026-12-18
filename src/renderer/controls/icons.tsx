import type React from "react";
import { Svg } from "../icons";

/* Icon riêng của Điều khiển nhanh: cùng hệ nét với icons.tsx (viewBox 24, nét tròn, độ dày theo cỡ). */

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
/** Hotspot: chấm phát sóng + hai vòng cung đối xứng. */
export const HotspotIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><path d="M8.7 8.7a4.7 4.7 0 0 0 0 6.6M15.3 8.7a4.7 4.7 0 0 1 0 6.6" /><path d="M5.8 5.8a8.8 8.8 0 0 0 0 12.4M18.2 5.8a8.8 8.8 0 0 1 0 12.4" /></Svg>
);
export const AirplaneIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M21 15.5v-1.7l-7.8-4.9V4.6a1.6 1.6 0 0 0-3.2 0v4.3L3 13.8v1.7l7-2.2v4.4l-2 1.5v1.5l4-1.1 4 1.1v-1.5l-2-1.5v-4.4Z" /></Svg>
);
export const SunIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="3.6" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18" /></Svg>
);
export const MicIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.8 11.5a6.2 6.2 0 0 0 12.4 0M12 17.7v2.8M9 20.5h6" /></Svg>
);
export const MicOffIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M9 8.5V6.5a3 3 0 0 1 5.6-1.5M15 10v1.5a3 3 0 0 1-4.7 2.5" /><path d="M5.8 11.5a6.2 6.2 0 0 0 9.9 5M18.2 11.5c0 .9-.2 1.7-.6 2.4M12 17.7v2.8M9 20.5h6" /><path d="m4 4 16 16" /></Svg>
);
/** Chụp vùng chọn: bốn góc ngắm. */
export const ScreenshotIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" /><circle cx="12" cy="12" r="2.4" /></Svg>
);
/** Quay màn hình: khung màn hình có chấm ghi. */
export const RecordIcon = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><rect x="3.5" y="5" width="17" height="14" rx="3" /><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" /></Svg>
);
export const LockIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size}><rect x="5.5" y="10.5" width="13" height="9" rx="2.2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></Svg>
);
export const ChevIcon = ({ size = 14 }: { size?: number }) => (<Svg size={size}><path d="m9 6 6 6-6 6" /></Svg>);
export const ExternalIcon = ({ size = 13 }: { size?: number }) => (<Svg size={size}><path d="M14 5h5v5M19 5l-8 8M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V8.5A1.5 1.5 0 0 1 6.5 7H10" /></Svg>);

/** Vạch sóng Wi-Fi (0–4), vạch tắt mờ đi. */
export function SignalBars({ bars, label }: { bars: number; label: string }) {
  return (
    <svg className="ctl-bars" width="16" height="12" viewBox="0 0 16 12" role="img" aria-label={label}>
      {[0, 1, 2, 3].map((i) => <rect key={i} x={i * 4} y={9 - i * 3} width="2.6" height={3 + i * 3} rx="1" className={i < bars ? "on" : ""} />)}
    </svg>
  );
}
