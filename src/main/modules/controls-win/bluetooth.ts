import { asArray, clampPct, isRecord, radioOf, text } from "./reason";
import type { BluetoothState, BtDevice, BtKind, UnavailableReason } from "./types";

const MAX_DEVICES = 30;

export const bluetoothUnavailable = (reason: UnavailableReason): BluetoothState => ({ status: "unavailable", reason, radio: "unknown", devices: [] });

/** Loại thiết bị từ System.Devices.Aep.Category (vd "Audio.Headphone", "Input.Mouse", "Communication.Phone"). */
export function btKindOf(category: string): BtKind {
  const c = category.toLowerCase();
  if (c.startsWith("audio") || c.includes("headset") || c.includes("headphone") || c.includes("speaker")) return "audio";
  if (c.startsWith("input") || c.includes("keyboard") || c.includes("mouse") || c.includes("gaming")) return "input";
  if (c.includes("phone")) return "phone";
  return "other";
}

/** ContainerId đến ở hai dạng ("{ABC-…}" từ nút Device, "abc-…" từ AEP): đưa về chữ thường không ngoặc. */
const containerKey = (v: unknown) => text(v, 64).replace(/[{}]/g, "").toLowerCase();

/** Chuẩn hoá kết quả op "bluetooth" của worker (WinRT Radio + DeviceInformation). */
export function parseBluetooth(raw: unknown): BluetoothState {
  if (!isRecord(raw)) return bluetoothUnavailable("error");
  if (raw.radio === null || raw.radio === undefined) return bluetoothUnavailable("no-radio");
  const radio = radioOf(raw.radio);
  const battery = new Map<string, number>();
  for (const b of asArray(raw.batteries)) {
    if (isRecord(b) && typeof b.battery === "number") battery.set(containerKey(b.container), clampPct(b.battery));
  }
  const seen = new Map<string, BtDevice>();
  for (const d of asArray(raw.devices)) {
    if (!isRecord(d)) continue;
    const id = containerKey(d.container);
    const name = text(d.name, 128).trim();
    if (!id || !name) continue;
    const cur: BtDevice = { id, name, kind: btKindOf(text(d.category, 64)), connected: radio === "on" && d.connected === true, battery: battery.get(id) ?? null };
    const prev = seen.get(id);
    // Một thiết bị có nhiều điểm kết nối (Classic + LE) cùng ContainerId: gộp như parseWifi, chỉ cần MỘT bản đang kết nối là coi đang kết nối.
    seen.set(id, prev ? { ...prev, connected: prev.connected || cur.connected, battery: prev.battery ?? cur.battery } : cur);
  }
  const devices = [...seen.values()].sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name)).slice(0, MAX_DEVICES);
  return { status: "ok", radio, devices };
}
