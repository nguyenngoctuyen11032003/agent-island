import { useAgentIcon } from "./appIcons";
import type { AgentSource } from "../core/types";
import type React from "react";
import type { AgentState } from "../core/types";
import { STATE_COLOR } from "./format";
import logoUrl from "./logo.png";

/** Icon của Agent Island (viên island có chấm xanh), có quầng sáng nhẹ. */
export function AppLogo({ size = 40, glow = true }: { size?: number; glow?: boolean }) {
  return <img className={`app-logo ${glow ? "glow" : ""}`} src={logoUrl} alt="" width={size} height={size} draggable={false} />;
}

/** Icon "đang chạy" DUY NHẤT của cả app: tam giác trong cung tròn đang quay (dạng có đếm là RunningRing: số thay tam giác).
 *  Cung là <svg> riêng nên xoay trên lớp của nó, tam giác đứng yên. `still`: chỉ tam giác (khung ngoài đã có vòng quay). */
export function RunGlyph({ size = 16, still = false }: { size?: number; still?: boolean }) {
  if (still) return <Svg size={size} className="ros-ic"><path d="m8.5 6.5 9 5.5-9 5.5Z" /></Svg>;
  return (
    <span className="ros-ic ros-ic-running" data-overlap-ok="own:hai lớp của một biểu tượng">
      <Svg size={size}><path d="m10 9 5 3-5 3Z" /></Svg>
      <Svg size={size} className="ros-arc"><path d="M20.5 12a8.5 8.5 0 1 1-4.1-7.3" /></Svg>
    </span>
  );
}

/** Mỗi trạng thái một hình khác nhau (không chỉ dựa vào màu). */
export function StateIcon({ state, size = 14, still }: { state: AgentState; size?: number; still?: boolean }) {
  const c = STATE_COLOR[state];
  const px = snapSize(size);
  const p = { width: px, height: px, viewBox: "0 0 16 16", fill: "none", stroke: c, strokeWidth: strokeFor(px, 16) * 1.1, shapeRendering: "geometricPrecision" as const, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (state) {
    case "running":
      return <span className="ic-state" style={{ color: c }}><RunGlyph size={size} still={still} /></span>;
    case "waiting":
      return <span className="ic-state ic-wait" style={{ color: c }}><Icon name="needs" size={size} /></span>;
    case "done":
      return <span className="ic-state ic-done" style={{ color: c }}><Icon name="check" size={size} /></span>;
    case "stale":
      return (<svg {...p}><path d="M8 2 14.5 13.5h-13Z" /><path d="M8 6.5v3M8 11.6h.01" /></svg>);
    case "ended":
      return (<svg {...p}><rect x="3.5" y="3.5" width="9" height="9" rx="2" strokeDasharray="2 2" /></svg>);
    default:
      return (<svg {...p}><circle cx="8" cy="8" r="5.6" /></svg>);
  }
}

export const FocusIcon = ({ size = 14 }: { size?: number }) => (<svg width={snapSize(size)} height={snapSize(size)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(snapSize(size)) * 1.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" shapeRendering="geometricPrecision"><path d="M8 16 16.5 7.5M9.5 7.5h7v7" /></svg>);
export const HideIcon = ({ size = 14 }: { size?: number }) => (<svg width={snapSize(size)} height={snapSize(size)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(snapSize(size))} strokeLinecap="round" aria-hidden="true" shapeRendering="geometricPrecision"><path d="m7 7 10 10M17 7 7 17" /></svg>);

/** Ảnh đại diện agent: vòng tròn kính tráng gương, màu theo trạng thái, hình theo trạng thái. */
/** Có icon ứng dụng thật (VS Code / app Claude / terminal): chỉ hiện icon đó. Trạng thái đã có ở vòng quay, màu và dòng chữ của hàng; không đè thêm icon nhỏ. */
export function AgentAvatar({ state, label, source }: { state: AgentState; label: string; source?: AgentSource }) {
  const url = useAgentIcon(source);
  // Đang chờ (null): giữ vòng tròn trống cùng cỡ, không vẽ biểu tượng trạng thái rồi đổi sang icon app.
  if (url !== undefined) return <span className={`av app ${state}`} role="img" aria-label={label} title={label}>{url && <img src={url} alt="" width={22} height={22} draggable={false} />}</span>;
  return <span className={`av ${state}`} role="img" aria-label={label} title={label}><StateIcon state={state} size={16} still /></span>;
}

const base = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const PATHS: Record<string, React.ReactElement> = {
  agent: <><rect x="3" y="4.5" width="18" height="15" rx="4.5" /><path d="m7.5 10 2.5 2-2.5 2M12.5 14.5h4" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.6 2.6L16 9.4" /></>,
  music: <><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11.5" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>,
  camera: <><path d="M3 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="m15 11 6-3v8l-6-3" /></>,
  warn: <><path d="M12 3 22 20H2Z" /><path d="M12 10v4M12 17h.01" /></>,
  focus: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r=".9" fill="currentColor" /></>,
  coffee: <><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z" /><path d="M17 10h2a2 2 0 0 1 0 4h-2M8 3v3M12 3v3" /></>,
  timer: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 10v3.5l2 1.5M10 2.8h4M18.4 6.6l1.1-1.1" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z" /><path d="M10 21h4" /></>,
  play: <path d="M8 5v14l11-7Z" fill="currentColor" />,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" /></>,
  next: <><path d="m6 5 9 7-9 7Z" fill="currentColor" /><path d="M19 5v14" /></>,
  prev: <><path d="m18 5-9 7 9 7Z" fill="currentColor" /><path d="M5 5v14" /></>,
  system: <><rect x="5" y="5" width="14" height="14" rx="4" /><path d="M9.5 2.5V5M14.5 2.5V5M9.5 19v2.5M14.5 19v2.5M2.5 9.5H5M2.5 14.5H5M19 9.5h2.5M19 14.5h2.5" /><rect x="9.5" y="9.5" width="5" height="5" rx="1.5" /></>,
  chat: <><path d="M12 4.5c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L4.5 19.5l1.2-3.3C4.3 14.9 3.5 13.3 3.5 11.5c0-3.9 3.8-7 8.5-7Z" /><path d="M12 8.6c.3 1.4 1.1 2.3 2.6 2.6-1.5.3-2.3 1.2-2.6 2.6-.3-1.4-1.1-2.3-2.6-2.6 1.5-.3 2.3-1.2 2.6-2.6Z" fill="currentColor" stroke="none" /></>,
  // Cờ lê phủ khung 16,4 đơn vị, đúng tâm (12,12) như các icon khác ở dock.
  tools: <path d="M16.4 4a4.8 4.8 0 0 0-6 6L3.8 16.6l3.6 3.6 6.6-6.6a4.8 4.8 0 0 0 6-6l-3 3-3-.6-.6-3Z" />,
  folder: <><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /></>,
  note: <><path d="M7 3h6.5L19 8.5V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M13 3.2V7a2 2 0 0 0 2 2h3.8M8.8 13h6.4M8.8 16.8h4" /></>,
  live: <g transform="translate(-1.6 0)"><path d="M8.2 4.2c3.1.3 5.3 2.6 5.3 5.6 0 .5.1.9.4 1.3l1.2 1.9c.2.3 0 .7-.4.7h-1.2v1.8a1.6 1.6 0 0 1-1.6 1.6h-1.6l-.6 2.7" /><path d="M17.6 9.4a3.6 3.6 0 0 1 0 5" /><path d="M20.2 7.2a7 7 0 0 1 0 9.4" /></g>,
  // Hộp lưu trữ (kệ tệp): khác hẳn mũi tên "tải xuống".
  shelf: <><rect x="3.5" y="4.5" width="17" height="4.8" rx="1.6" /><path d="M5.2 9.3v8.2a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2V9.3M10 13.2h4" /></>,
  // Danh sách việc: khác dấu tích tròn của trạng thái "đã xong".
  tasks: <><path d="m3.8 7 1.7 1.7 3-3.4M3.8 16l1.7 1.7 3-3.4M12.5 7.2h7.7M12.5 16.2h7.7" /></>,
  // Hẹn lại: đồng hồ báo thức nhỏ kèm chữ z, khác "đồng hồ".
  snooze: <><path d="M13.2 6.1A7.5 7.5 0 1 0 18.9 12" /><path d="M11.5 9.6v4l2.6 1.7M16 3.5h4.5L16 8.5h4.5" /></>,
  // Bảng kẹp có dòng chữ: không còn giống cục pin.
  clip: <><path d="M8.5 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1.5" /><rect x="8.5" y="3" width="7" height="4" rx="1.4" /><path d="M8.8 12h6.4M8.8 16h4" /></>,
  ruler: <><rect x="2.5" y="8" width="19" height="8" rx="2" /><path d="M7 8v3M11 8v4M15 8v3M18.5 8v2" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />,
  sliders: <><path d="M4 7.5h8.5M16.5 7.5H20M4 16.5h3.5M11.5 16.5H20" /><circle cx="14.5" cy="7.5" r="2.2" /><circle cx="9.5" cy="16.5" r="2.2" /></>,
  gear: <><path d="M9.38 5.30L10.49 2.92L13.51 2.92L14.62 5.30L14.89 5.40L17.35 4.51L19.49 6.65L18.60 9.11L18.70 9.38L21.08 10.49L21.08 13.51L18.70 14.62L18.60 14.89L19.49 17.35L17.35 19.49L14.89 18.60L14.62 18.70L13.51 21.08L10.49 21.08L9.38 18.70L9.11 18.60L6.65 19.49L4.51 17.35L5.40 14.89L5.30 14.62L2.92 13.51L2.92 10.49L5.30 9.38L5.40 9.11L4.51 6.65L6.65 4.51L9.11 5.40Z" /><circle cx="12" cy="12" r="3.1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  branch: <><circle cx="7" cy="5.5" r="2" /><circle cx="7" cy="18.5" r="2" /><circle cx="17" cy="8.5" r="2" /><path d="M7 7.5v9M17 10.5c0 3.5-4 3.5-8.5 6" /></>,
  pin: <><path d="M12 16.5V21" /><path d="M8.5 3.5h7l-1 6 3 3.5v1.5h-11V13l3-3.5Z" /></>,
  send: <path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5" />,
  battery: <><rect x="3" y="8" width="16" height="9" rx="2" /><path d="M21 11v3" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />,
  sparkle: <><path d="M12 3c.7 5 3.6 7.9 8.6 8.6-5 .7-7.9 3.6-8.6 8.6-.7-5-3.6-7.9-8.6-8.6C8.4 10.9 11.3 8 12 3Z" fill="currentColor" stroke="none" /><path d="M19 3v3M17.5 4.5h3" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  tick: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  book: <><path d="M12 6.8C10.3 5.6 8 5 5 5a1 1 0 0 0-1 1v11.5a1 1 0 0 0 1 1c3 0 5.3.5 7 1.7 1.7-1.2 4-1.7 7-1.7a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1c-3 0-5.3.6-7 1.8Z" /><path d="M12 6.8v13.4" /></>,
  day: <><rect x="4" y="5.5" width="16" height="14.5" rx="3.5" /><path d="M8.5 3.5v3.5M15.5 3.5v3.5M8.5 13.5l2.5 2.5 4.5-4.5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  speaker: <><path d="M4 9.5v5h4l5 4v-13l-5 4Z" /><path d="M16.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /></>,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />,
  shield: <><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6Z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" /></>,
  chev: <path d="m9 5 7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  expand: <><path d="M14 4h6v6" /><path d="M20 4l-7 7" /><path d="M10 20H4v-6" /><path d="M4 20l7-7" /></>,
  shrink: <><path d="M20 4l-6 6" /><path d="M14 5v5h5" /><path d="M4 20l6-6" /><path d="M10 19v-5H5" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5" /><path d="M20 3.8v4.7h-4.7" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
  compose: <><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L12 15l-4 1 1-4z" /></>,
  keyboard: <><rect x="3" y="6" width="18" height="12" rx="3" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-1-1.4-1-2.5 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3Z" /><path d="M7.5 11h.01M10 7.5h.01M14.5 7.5h.01" /></>,
  shuffle: <><path d="M3 7h3.5c2 0 3.3 1 4.5 3l2 4c1.2 2 2.5 3 4.5 3H21" /><path d="M3 17h3.5c1.3 0 2.3-.4 3.1-1.2M21 7h-3.5c-1.3 0-2.3.4-3.1 1.2" /><path d="m18.5 4.5 2.5 2.5-2.5 2.5M18.5 14.5l2.5 2.5-2.5 2.5" /></>,
  repeat: <><path d="M4 11V9a3 3 0 0 1 3-3h13M20 6l-3-3M20 6l-3 3" /><path d="M20 13v2a3 3 0 0 1-3 3H4M4 18l3 3M4 18l3-3" /></>,
  repeat1: <><path d="M4 11V9a3 3 0 0 1 3-3h13M20 6l-3-3M20 6l-3 3" /><path d="M20 13v2a3 3 0 0 1-3 3H4M4 18l3 3M4 18l3-3" /><path d="M11 10.5l1.2-.8v4.6" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="3" /><path d="m4.2 8.2 6.3 4.5a2.6 2.6 0 0 0 3 0l6.3-4.5" /></>,
  inbox: <><path d="M4 13.5 6.2 6.6A2 2 0 0 1 8.1 5.2h7.8a2 2 0 0 1 1.9 1.4L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20" /></>,
  edit: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.2V12l3.2 2" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11.2v5M12 7.8h.01" /></>,
  eye: <><path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  screen: <><rect x="3" y="4" width="18" height="13" rx="3" /><path d="M9 20.5h6M12 17v3.5" /><path d="m9.5 8.5 5.2 2.2-2.2.9-.9 2.2Z" fill="currentColor" stroke="none" /></>,
  shot: <><path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" /><circle cx="12" cy="12" r="2.4" /></>,
  needs: <><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-4 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></>,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />,
};
/** Lưới kích thước chuẩn: icon luôn là số chẵn (12/14/16/18/20/24…) để nét rơi đúng điểm ảnh, không bị nhòe. */
export const snapSize = (n: number) => Math.max(10, Math.round(n / 2) * 2);
/** Nét vẽ thực tế trên màn hình (px) giữ đều ở mọi cỡ, như bộ icon của ChatGPT/Gemini: 1.5px cho icon nhỏ, dày dần khi lớn. */
export const strokeFor = (px: number, box = 24) => ((px <= 16 ? 1.5 : px <= 20 ? 1.65 : 1.85) * box) / px;

/** Khung `<svg>` dùng chung cho mọi bộ icon: lưới chẵn (snapSize), nét tròn, độ dày theo cỡ (strokeFor), ẩn khỏi trình đọc màn hình trừ khi có `label`.
 *  `box` là cạnh viewBox (mặc định 24); `weight` nhân độ dày nét cho icon cần đậm/nhạt hơn. */
export function Svg({ size, box = 24, weight = 1, label, className, children }: { size: number; box?: number; weight?: number; label?: string; className?: string; children: React.ReactNode }) {
  const px = snapSize(size);
  return (
    <svg className={className} width={px} height={px} viewBox={`0 0 ${box} ${box}`} fill="none" stroke="currentColor" strokeWidth={strokeFor(px, box) * weight} strokeLinecap="round" strokeLinejoin="round"
      shapeRendering="geometricPrecision" focusable="false" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      {children}
    </svg>
  );
}

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const px = snapSize(size);
  return <svg {...base} width={px} height={px} strokeWidth={strokeFor(px)} shapeRendering="geometricPrecision">{PATHS[name] ?? PATHS.agent}</svg>;
}
