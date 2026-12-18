/**
 * Island thông minh — nhận biết công cụ chụp/quay màn hình (thuần, không import electron).
 * Hai cách nhận biết, KHÔNG có cách nào đoán được ý định tuyệt đối:
 *  - "process": tiến trình đang chạy ⇒ có thể đang quay (OBS, Bandicam…). Cũng là tiến trình tạm của lớp phủ cắt ảnh (ScreenClippingHost).
 *  - "foreground": cửa sổ tiền cảnh là công cụ chụp (Snipping Tool, ShareX…). Công cụ thường trú trong khay (ShareX, Game Bar)
 *    luôn chạy nên KHÔNG dùng "process" cho chúng, chỉ khi chúng ở tiền cảnh (hoặc phím tắt, xem smart-keys).
 */
import { normalizeSmartApp, overrideFor, type SmartAppOverride } from "./smart-settings";

export type CaptureTrigger = "process" | "foreground";
export interface CaptureTool { id: string; label: string; exes: readonly string[]; trigger: CaptureTrigger }

export const CAPTURE_TOOLS: readonly CaptureTool[] = [
  // Quay màn hình: đang chạy là coi như có thể đang quay/phát trực tiếp.
  { id: "obs", label: "OBS Studio", exes: ["obs64", "obs32", "obs"], trigger: "process" },
  { id: "streamlabs", label: "Streamlabs", exes: ["streamlabs desktop", "streamlabs obs", "slobs"], trigger: "process" },
  { id: "xsplit", label: "XSplit", exes: ["xsplit.core", "xsplit.gamecaster"], trigger: "process" },
  { id: "bandicam", label: "Bandicam", exes: ["bdcam", "bandicam"], trigger: "process" },
  { id: "screentogif", label: "ScreenToGif", exes: ["screentogif"], trigger: "process" },
  { id: "loom", label: "Loom", exes: ["loom"], trigger: "process" },
  { id: "camtasia", label: "Camtasia", exes: ["camrecorder", "camtasiarecorder"], trigger: "process" },
  // Lớp phủ cắt ảnh của Windows (Win+Shift+S / Print Screen): chỉ tồn tại trong lúc đang cắt.
  { id: "clip-overlay", label: "Windows Snipping", exes: ["screenclippinghost"], trigger: "process" },
  // Chụp ảnh: chỉ khi cửa sổ của nó ở tiền cảnh.
  { id: "snipping", label: "Snipping Tool", exes: ["snippingtool", "screensketch"], trigger: "foreground" },
  { id: "gamebar", label: "Xbox Game Bar", exes: ["gamebar", "gamebarftserver", "gamebarpresencewriter"], trigger: "foreground" },
  { id: "sharex", label: "ShareX", exes: ["sharex"], trigger: "foreground" },
  { id: "greenshot", label: "Greenshot", exes: ["greenshot"], trigger: "foreground" },
  { id: "lightshot", label: "Lightshot", exes: ["lightshot"], trigger: "foreground" },
  { id: "snagit", label: "Snagit", exes: ["snagit32", "snagiteditor", "snagitcapture", "snagit"], trigger: "foreground" },
  { id: "flameshot", label: "Flameshot", exes: ["flameshot"], trigger: "foreground" },
  { id: "picpick", label: "PicPick", exes: ["picpick"], trigger: "foreground" },
  { id: "screenpresso", label: "Screenpresso", exes: ["screenpresso"], trigger: "foreground" },
];

export interface CaptureSource { id: string; label: string; how: CaptureTrigger; exe: string }

const BY_EXE: ReadonlyMap<string, CaptureTool> = new Map(CAPTURE_TOOLS.flatMap((t) => t.exes.map((e) => [e, t] as const)));

/** Công cụ chụp/quay tương ứng tên tiến trình (đã chuẩn hóa), hoặc undefined. */
export const captureToolOf = (exe: string): CaptureTool | undefined => BY_EXE.get(normalizeSmartApp(exe));

/**
 * Nguồn chụp/quay đang hoạt động. `procs`: tên tiến trình đang chạy (có thể null nếu chưa đọc được); `fgExe`: tiến trình tiền cảnh.
 * Ứng dụng có ghi đè "normal" bị bỏ qua (người dùng nói: đừng coi nó là công cụ chụp).
 */
export function captureSources(procs: ReadonlySet<string> | null, fgExe: string, overrides: readonly SmartAppOverride[] = []): CaptureSource[] {
  const out: CaptureSource[] = [];
  const seen = new Set<string>();
  const add = (t: CaptureTool, exe: string, how: CaptureTrigger) => {
    if (seen.has(t.id) || overrideFor(overrides, exe) === "normal") return;
    seen.add(t.id);
    out.push({ id: t.id, label: t.label, how, exe });
  };
  if (procs) for (const p of procs) { const t = BY_EXE.get(p); if (t && t.trigger === "process") add(t, p, "process"); }
  const fg = normalizeSmartApp(fgExe);
  const ft = fg ? BY_EXE.get(fg) : undefined;
  if (ft) add(ft, fg, "foreground");
  return out;
}

/** Tập tên tiến trình chuẩn hóa từ danh sách tasklist. */
export function procNameSet(names: Iterable<string>): Set<string> {
  const s = new Set<string>();
  for (const n of names) { const e = n.toLowerCase().replace(/\.exe$/, ""); if (BY_EXE.has(e)) s.add(e); }
  return s;
}
