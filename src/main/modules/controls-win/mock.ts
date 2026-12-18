import { parseAirplane } from "./extras";
import type { AirplaneState, AudioState, BluetoothState, CaptureState, DisplayState, HotspotState, CommandResult, ControlsAdapter, ControlsCommand, UnavailableReason, WifiState } from "./types";

/**
 * Adapter giả (Agent E): dùng cho test và chạy thử giao diện mà không đụng radio/âm thanh thật của máy
 * (`AGENT_ISLAND_MOCK_CONTROLS=1`). Dữ liệu là tên giả, không lấy từ máy.
 */
export interface MockOptions {
  fail?: Partial<Record<ControlsCommand["type"], UnavailableReason>>; latencyMs?: number;
  /** Ghi đè khả năng/phần có sẵn (ví dụ máy để bàn không có độ sáng, máy không quay được). */
  hotspot?: HotspotState; display?: DisplayState; capture?: CaptureState; mic?: boolean;
}

export function createMockAdapter(opts: MockOptions = {}): ControlsAdapter {
  const wifi: WifiState = {
    status: "ok", radio: "on", current: null,
    networks: [
      { ssid: "Home Wi-Fi", signal: 82, secured: true, saved: true, connected: true, profile: "Home Wi-Fi" },
      { ssid: "Office_5G", signal: 64, secured: true, saved: true, connected: false, profile: "Office_5G" },
      { ssid: "Cafe Guest", signal: 41, secured: false, saved: false, connected: false, profile: "" },
      { ssid: "Neighbor", signal: 22, secured: true, saved: false, connected: false, profile: "" },
    ],
  };
  const bt: BluetoothState = {
    status: "ok", radio: "on",
    devices: [
      { id: "mock-1", name: "Headphones", kind: "audio", connected: true, battery: 72 },
      { id: "mock-2", name: "Keyboard", kind: "input", connected: true, battery: 18 },
      { id: "mock-3", name: "Phone", kind: "phone", connected: false, battery: null },
    ],
  };
  const audio: AudioState = {
    status: "ok", master: { level: 35, muted: false },
    outputs: [{ id: "out-1", name: "Speakers", isDefault: true }, { id: "out-2", name: "Headphones", isDefault: false }],
    mic: opts.mic === false ? null : { muted: false },
    apps: [
      { key: "music", name: "Music", level: 80, muted: false, canMute: true, active: true },
      { key: "browser", name: "Browser", level: 100, muted: false, canMute: false, active: false },
      { key: "system", name: "system", level: 100, muted: false, canMute: true, active: false },
    ],
  };
  const hotspot: HotspotState = opts.hotspot ?? { status: "ok", on: false, changing: false, clients: 0, maxClients: 8 };
  const display: DisplayState = opts.display ?? { status: "ok", brightness: 70, levels: [] };
  const capture: CaptureState = opts.capture ?? { status: "ok", shot: true, record: true };
  let captureUntil = 0; // giả lập phiên chụp kéo dài 1,5 s
  const airplaneNow = (): AirplaneState => parseAirplane({ radios: [{ kind: "WiFi", state: wifi.radio === "on" ? "On" : "Off" }, { kind: "Bluetooth", state: bt.radio === "on" ? "On" : "Off" }] });
  const wait = () => (opts.latencyMs ? new Promise((r) => setTimeout(r, opts.latencyMs)) : Promise.resolve());
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const syncCurrent = () => { wifi.current = wifi.radio === "on" ? wifi.networks.find((n) => n.connected) ?? null : null; };
  syncCurrent();

  return {
    async readAudio() { await wait(); return clone(audio); },
    async readWifi() { await wait(); return clone(wifi.radio === "on" ? wifi : { ...wifi, networks: [], current: null }); },
    async readHotspot() { await wait(); return clone(hotspot); },
    async readAirplane() { await wait(); return airplaneNow(); },
    async readDisplay() { await wait(); return clone(display); },
    async readCapture() { await wait(); return clone(capture); },
    async captureActive() { return Date.now() < captureUntil; },
    async readBluetooth() { await wait(); return clone(bt.radio === "on" ? bt : { ...bt, devices: bt.devices.map((d) => ({ ...d, connected: false })) }); },
    async run(cmd): Promise<CommandResult> {
      await wait();
      const f = opts.fail?.[cmd.type];
      if (f) return { ok: false, reason: f };
      switch (cmd.type) {
        case "radio": if (cmd.kind === "wifi") { wifi.radio = cmd.on ? "on" : "off"; syncCurrent(); } else bt.radio = cmd.on ? "on" : "off"; break;
        case "wifi-connect": { const n = wifi.networks.find((x) => x.profile === cmd.profile); if (!n) return { ok: false, reason: "error" }; wifi.networks.forEach((x) => { x.connected = x === n; }); syncCurrent(); break; }
        case "wifi-disconnect": wifi.networks.forEach((x) => { x.connected = false; }); syncCurrent(); break;
        case "volume": if (audio.master) audio.master.level = cmd.level; break;
        case "mute": if (audio.master) audio.master.muted = cmd.muted; break;
        case "output": if (!audio.outputs.some((o) => o.id === cmd.id)) return { ok: false, reason: "error" }; audio.outputs.forEach((o) => { o.isDefault = o.id === cmd.id; }); break;
        case "hotspot": if (hotspot.status !== "ok") return { ok: false, reason: hotspot.reason ?? "error" }; hotspot.on = cmd.on; hotspot.clients = cmd.on ? 1 : 0; break;
        case "airplane": wifi.radio = cmd.on ? "off" : "on"; bt.radio = cmd.on ? "off" : "on"; syncCurrent(); break;
        case "brightness": if (display.status !== "ok") return { ok: false, reason: "no-display" }; display.brightness = cmd.level; break;
        case "mic-mute": if (!audio.mic) return { ok: false, reason: "no-mic" }; audio.mic.muted = cmd.muted; break;
        case "capture": if (cmd.mode === "record" && !capture.record) return { ok: false, reason: "unsupported" }; captureUntil = Date.now() + 1500; break;
        case "app-volume": case "app-mute": {
          const a = audio.apps.find((x) => x.key === cmd.key); if (!a) return { ok: false, reason: "error" };
          if (cmd.type === "app-volume") a.level = cmd.level; else if (!a.canMute) return { ok: false, reason: "unsupported" }; else a.muted = cmd.muted;
          break;
        }
      }
      return { ok: true };
    },
    stop() { /* không có tài nguyên */ },
  };
}
