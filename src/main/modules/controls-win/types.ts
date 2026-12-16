/**
 * Kiểu dữ liệu của tính năng Điều khiển nhanh (Agent E). Thuần kiểu, không import gì:
 * main (service, adapter) và renderer (ControlsTab, types/controls.d.ts) dùng chung.
 */

/** Lý do một phần không khả dụng / một lệnh thất bại. Renderer dịch bằng i18n "controls.reason.<mã>". */
export type UnavailableReason =
  | "not-windows" | "module-off" | "no-adapter" | "no-radio" | "no-output" | "access-denied"
  | "timeout" | "worker-failed" | "unsupported" | "invalid" | "error";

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

export interface AudioOutput { id: string; name: string; isDefault: boolean }
export interface AudioApp { key: string; name: string; level: number; muted: boolean; canMute: boolean; active: boolean }
export interface AudioState {
  status: SectionStatus; reason?: UnavailableReason;
  master: { level: number; muted: boolean } | null;
  outputs: AudioOutput[]; apps: AudioApp[];
  appsError?: boolean;
}

export interface ControlsState { wifi: WifiState; bluetooth: BluetoothState; audio: AudioState; at: number }

export type RadioKind = "wifi" | "bluetooth";
export type ControlsCommand =
  | { type: "radio"; kind: RadioKind; on: boolean }
  | { type: "wifi-connect"; profile: string }
  | { type: "wifi-disconnect" }
  | { type: "volume"; level: number }
  | { type: "mute"; muted: boolean }
  | { type: "output"; id: string }
  | { type: "app-volume"; key: string; level: number }
  | { type: "app-mute"; key: string; muted: boolean };

export type CommandResult = { ok: true } | { ok: false; reason: UnavailableReason };

/** Phần phụ thuộc hệ điều hành, tách riêng để test bằng adapter giả. Không bao giờ ném lỗi: lỗi nằm trong trạng thái/kết quả. */
export interface ControlsAdapter {
  readAudio(): Promise<AudioState>;
  readWifi(scan: boolean): Promise<WifiState>;
  readBluetooth(): Promise<BluetoothState>;
  run(cmd: ControlsCommand): Promise<CommandResult>;
  stop(): void;
}
