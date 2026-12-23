import { audioUnavailable, parseAudio } from "../main/modules/controls-win/audio";
import { bluetoothUnavailable, parseBluetooth } from "../main/modules/controls-win/bluetooth";
import { airplaneUnavailable, captureUnavailable, displayUnavailable, hotspotUnavailable, parseAirplane, parseCapture, parseDisplay, parseHotspot } from "../main/modules/controls-win/extras";
import { asArray, isRecord, reasonOf } from "../main/modules/controls-win/reason";
import { CONTROLS_PS } from "../main/modules/controls-win/script";
import type { CommandResult, ControlsAdapter, ControlsCommand } from "../main/modules/controls-win/types";
import { parseWifi, wifiUnavailable } from "../main/modules/controls-win/wifi";
import { PsRpc, RpcError } from "../main/modules/controls-win/worker";
import { spawnPs, writeScript } from "../main/modules/ps";

/**
 * Adapter Điều khiển nhanh cho Windows (Agent E): worker PowerShell thường trú (controls-win/script.ts) + parser thuần.
 * Không sửa platform/windows.ts (thuộc phần focus cửa sổ).
 */
export interface RpcLike { call(op: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>; stop(): void }

const codeOf = (e: unknown) => (e instanceof RpcError ? e.code : "error");
/** Bật/tắt radio có thể mất vài giây (driver), cho dài hơn mặc định. */
const RADIO_TIMEOUT_MS = 15_000;
/** Hotspot: bật/tắt bộ phát Wi-Fi ảo, có thể mất 10–20 s (Await trong script chờ tối đa 25 s). */
const HOTSPOT_TIMEOUT_MS = 30_000;
/** Mở lớp phủ Snipping Tool lần đầu có thể mất ~2,5 s (khởi động nguội) + chờ công tắc chế độ. */
const CAPTURE_TIMEOUT_MS = 15_000;

/** Nối Wi-Fi: Windows bắt tay + xin địa chỉ thường mất 2–6 s; quá hạn này coi là không nối được. */
const WIFI_WAIT_MS = 15_000;
const WIFI_POLL_MS = 600;
export interface AdapterOptions { wifiWaitMs?: number; wifiPollMs?: number }

export function createRpcAdapter(rpc: RpcLike, opts: AdapterOptions = {}): ControlsAdapter {
  const wifiWaitMs = opts.wifiWaitMs ?? WIFI_WAIT_MS, wifiPollMs = opts.wifiPollMs ?? WIFI_POLL_MS;
  let stopped = false;
  async function exec(op: string, args: Record<string, unknown>, timeoutMs?: number): Promise<CommandResult> {
    try {
      const r = await rpc.call(op, args, timeoutMs);
      if (op === "set-app" && r === 0) return { ok: false, reason: "error" }; // ứng dụng đã thoát
      return { ok: true };
    } catch (e) { return { ok: false, reason: reasonOf(codeOf(e)) }; }
  }
  /**
   * WlanConnect chỉ nhận yêu cầu rồi trả về ngay: sai mật khẩu, ngoài vùng phủ… đều im lặng. Đọc lại tới khi đúng hồ sơ hiện là đã nối.
   * Không đọc được danh sách mạng (thiếu quyền vị trí, lỗi) thì không có căn cứ để báo hỏng: giữ kết quả của lệnh.
   */
  async function connectWifi(profile: string): Promise<CommandResult> {
    const r = await exec("wifi-connect", { profile });
    if (!r.ok) return r;
    const until = Date.now() + wifiWaitMs;
    for (;;) {
      if (stopped) return { ok: false, reason: "module-off" };
      let raw: unknown;
      try { raw = await rpc.call("wifi", { scan: false }); } catch { return r; }
      const st = parseWifi(raw);
      if (st.status !== "ok" || st.listError) return r;
      if (asArray((raw as { networks?: unknown }).networks).some((n) => isRecord(n) && n.connected === true && n.profile === profile)) return r;
      if (Date.now() >= until) return { ok: false, reason: "connect-failed" };
      await new Promise((res) => setTimeout(res, wifiPollMs));
    }
  }
  return {
    async readAudio() { try { return parseAudio(await rpc.call("audio")); } catch (e) { return audioUnavailable(reasonOf(codeOf(e))); } },
    async readWifi(scan) { try { return parseWifi(await rpc.call("wifi", { scan })); } catch (e) { return wifiUnavailable(reasonOf(codeOf(e))); } },
    async readBluetooth() { try { return parseBluetooth(await rpc.call("bluetooth")); } catch (e) { return bluetoothUnavailable(reasonOf(codeOf(e))); } },
    async readHotspot() { try { return parseHotspot(await rpc.call("hotspot")); } catch (e) { return hotspotUnavailable(reasonOf(codeOf(e))); } },
    async readAirplane() { try { return parseAirplane(await rpc.call("airplane")); } catch (e) { return airplaneUnavailable(reasonOf(codeOf(e))); } },
    async readDisplay() { try { return parseDisplay(await rpc.call("display")); } catch (e) { return displayUnavailable(reasonOf(codeOf(e))); } },
    async readCapture() { try { return parseCapture(await rpc.call("capture-caps")); } catch (e) { return captureUnavailable(reasonOf(codeOf(e))); } },
    async captureActive() { try { const r = await rpc.call("capture-active", {}, 4000); return typeof r === "boolean" ? r : null; } catch { return null; } },
    run(cmd: ControlsCommand) {
      switch (cmd.type) {
        case "radio": return exec("set-radio", { kind: cmd.kind === "wifi" ? "WiFi" : "Bluetooth", on: cmd.on }, RADIO_TIMEOUT_MS);
        case "wifi-connect": return connectWifi(cmd.profile);
        case "wifi-disconnect": return exec("wifi-disconnect", {});
        case "volume": return exec("set-volume", { level: cmd.level });
        case "mute": return exec("set-mute", { muted: cmd.muted });
        case "output": return exec("set-output", { id: cmd.id });
        case "app-volume": return exec("set-app", { key: cmd.key, level: cmd.level, mute: -1 });
        case "app-mute": return exec("set-app", { key: cmd.key, level: -1, mute: cmd.muted ? 1 : 0 });
        case "hotspot": return exec("set-hotspot", { on: cmd.on }, HOTSPOT_TIMEOUT_MS);
        case "airplane": return exec("set-airplane", { on: cmd.on }, RADIO_TIMEOUT_MS * 3);
        case "brightness": return exec("set-brightness", { level: cmd.level });
        case "mic-mute": return exec("set-mic-mute", { muted: cmd.muted });
        case "capture": return exec("capture", { record: cmd.mode === "record" }, CAPTURE_TIMEOUT_MS);
      }
    },
    stop() { stopped = true; rpc.stop(); },
  };
}

/** Adapter thật: script ghi vào ~/.agent-island/controls.ps1 ở lần gọi đầu, PowerShell sống tới khi module tắt. */
export function createWindowsControlsAdapter(): ControlsAdapter {
  let script = "";
  const rpc = new PsRpc((onLine) => {
    script ||= writeScript("controls.ps1", CONTROLS_PS);
    const p = spawnPs(script, onLine);
    return { stdin: p.stdin, kill: () => { p.kill(); }, on: (_ev, cb) => { p.on("exit", () => cb()); } };
  });
  return createRpcAdapter(rpc);
}
