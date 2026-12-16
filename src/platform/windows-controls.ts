import { audioUnavailable, parseAudio } from "../main/modules/controls-win/audio";
import { bluetoothUnavailable, parseBluetooth } from "../main/modules/controls-win/bluetooth";
import { reasonOf } from "../main/modules/controls-win/reason";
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

export function createRpcAdapter(rpc: RpcLike): ControlsAdapter {
  async function exec(op: string, args: Record<string, unknown>, timeoutMs?: number): Promise<CommandResult> {
    try {
      const r = await rpc.call(op, args, timeoutMs);
      if (op === "set-app" && r === 0) return { ok: false, reason: "error" }; // ứng dụng đã thoát
      return { ok: true };
    } catch (e) { return { ok: false, reason: reasonOf(codeOf(e)) }; }
  }
  return {
    async readAudio() { try { return parseAudio(await rpc.call("audio")); } catch (e) { return audioUnavailable(reasonOf(codeOf(e))); } },
    async readWifi(scan) { try { return parseWifi(await rpc.call("wifi", { scan })); } catch (e) { return wifiUnavailable(reasonOf(codeOf(e))); } },
    async readBluetooth() { try { return parseBluetooth(await rpc.call("bluetooth")); } catch (e) { return bluetoothUnavailable(reasonOf(codeOf(e))); } },
    run(cmd: ControlsCommand) {
      switch (cmd.type) {
        case "radio": return exec("set-radio", { kind: cmd.kind === "wifi" ? "WiFi" : "Bluetooth", on: cmd.on }, RADIO_TIMEOUT_MS);
        case "wifi-connect": return exec("wifi-connect", { profile: cmd.profile });
        case "wifi-disconnect": return exec("wifi-disconnect", {});
        case "volume": return exec("set-volume", { level: cmd.level });
        case "mute": return exec("set-mute", { muted: cmd.muted });
        case "output": return exec("set-output", { id: cmd.id });
        case "app-volume": return exec("set-app", { key: cmd.key, level: cmd.level, mute: -1 });
        case "app-mute": return exec("set-app", { key: cmd.key, level: -1, mute: cmd.muted ? 1 : 0 });
      }
    },
    stop() { rpc.stop(); },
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
