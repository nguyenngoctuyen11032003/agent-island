/**
 * Kiểu dữ liệu của tính năng Điều khiển nhanh (Agent E). Thuần kiểu, không import gì:
 * main (service, adapter) và renderer (ControlsTab, types/controls.d.ts) dùng chung.
 */

/** Lý do một phần không khả dụng / một lệnh thất bại. Renderer dịch bằng i18n "controls.reason.<mã>". */
export type UnavailableReason =
  | "not-windows" | "module-off" | "no-adapter" | "no-radio" | "no-output" | "access-denied"
  | "timeout" | "worker-failed" | "unsupported" | "invalid" | "error"
  | "no-internet" | "policy" | "busy" | "no-display" | "no-mic" | "no-capture" | "connect-failed";

export type SectionStatus = "loading" | "ok" | "unavailable";
export type RadioState = "on" | "off" | "disabled" | "unknown";

export interface WifiNetwork { ssid: string; signal: number; secured: boolean; saved: boolean; connected: boolean; profile: string }
export interface WifiState {
  status: SectionStatus; reason?: UnavailableReason; radio: RadioState;
  networks: WifiNetwork[]; current: WifiNetwork | null;
  /** Đọc được radio nhưng không đọc được danh sách mạng (thường do quyền vị trí). */
  listError?: UnavailableReason;
}

export type BtKind = "audio" | "input" | "phone" | "other";
export interface BtDevice { id: string; name: string; kind: BtKind; connected: boolean; battery: number | null }
export interface BluetoothState { status: SectionStatus; reason?: UnavailableReason; radio: RadioState; devices: BtDevice[] }

/** Mobile Hotspot (WinRT NetworkOperatorTetheringManager). `on` = đang phát; `changing` = đang bật/tắt (InTransition). */
export interface HotspotState { status: SectionStatus; reason?: UnavailableReason; on: boolean; changing: boolean; clients: number; maxClients: number }
/** Chế độ máy bay = mọi bộ phát (Wi-Fi, Bluetooth, di động…) đều tắt; `radios` là số bộ phát tìm thấy. */
export interface AirplaneState { status: SectionStatus; reason?: UnavailableReason; on: boolean; radios: number }
/** Độ sáng màn hình trong của laptop (WMI WmiMonitorBrightness); `null` khi không có (máy để bàn, màn ngoài). */
export interface DisplayState { status: SectionStatus; reason?: UnavailableReason; brightness: number | null; levels: number[] }
/** Khả năng chụp / quay màn hình bằng Snipping Tool trên máy này (đọc một lần, không đổi khi chạy). */
export interface CaptureState { status: SectionStatus; reason?: UnavailableReason; shot: boolean; record: boolean }
/** Micro mặc định của hệ thống (Core Audio, thiết bị ghi). */
export interface MicState { muted: boolean }

export interface AudioOutput { id: string; name: string; isDefault: boolean }
export interface AudioApp { key: string; name: string; level: number; muted: boolean; canMute: boolean; active: boolean }
export interface AudioState {
  status: SectionStatus; reason?: UnavailableReason;
  master: { level: number; muted: boolean } | null;
  outputs: AudioOutput[]; apps: AudioApp[];
  appsError?: boolean;
  /** Micro mặc định; `null` khi máy không có thiết bị ghi (ô micro bị ẩn). */
  mic?: MicState | null;
}

export interface ControlsState {
  wifi: WifiState; bluetooth: BluetoothState; audio: AudioState;
  hotspot: HotspotState; airplane: AirplaneState; display: DisplayState; capture: CaptureState;
  at: number;
}
export type CaptureMode = "shot" | "record";

export type RadioKind = "wifi" | "bluetooth";
export type ControlsCommand =
  | { type: "radio"; kind: RadioKind; on: boolean }
  | { type: "wifi-connect"; profile: string }
  | { type: "wifi-disconnect" }
  | { type: "volume"; level: number }
  | { type: "mute"; muted: boolean }
  | { type: "output"; id: string }
  | { type: "app-volume"; key: string; level: number }
  | { type: "app-mute"; key: string; muted: boolean }
  | { type: "hotspot"; on: boolean }
  | { type: "airplane"; on: boolean }
  | { type: "brightness"; level: number }
  | { type: "mic-mute"; muted: boolean }
  | { type: "capture"; mode: CaptureMode };

export type CommandResult = { ok: true } | { ok: false; reason: UnavailableReason };

/** Phần phụ thuộc hệ điều hành, tách riêng để test bằng adapter giả. Không bao giờ ném lỗi: lỗi nằm trong trạng thái/kết quả. */
export interface ControlsAdapter {
  readAudio(): Promise<AudioState>;
  readWifi(scan: boolean): Promise<WifiState>;
  readBluetooth(): Promise<BluetoothState>;
  readHotspot(): Promise<HotspotState>;
  readAirplane(): Promise<AirplaneState>;
  readDisplay(): Promise<DisplayState>;
  /** Khả năng chụp/quay (đọc một lần). */
  readCapture(): Promise<CaptureState>;
  /** true khi lớp phủ chụp/quay của Snipping Tool đang hiện (null = không đọc được). Rẻ, gọi mỗi ~0,7 s khi có phiên. */
  captureActive(): Promise<boolean | null>;
  run(cmd: ControlsCommand): Promise<CommandResult>;
  stop(): void;
}
