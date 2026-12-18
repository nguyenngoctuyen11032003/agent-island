import type { WinSttReason } from "./voice-engine";

/** Dòng JSON mà helper nhận dạng của Windows in ra (xem main/audio/win-stt.ts). */
export type WinSttEvent =
  | { t: "ready" | "started" | "stopped"; x: string }
  | { t: "partial" | "final" | "done"; x: string }
  | { t: "error"; x: string };

export function parseWinSttLine(line: string): WinSttEvent | null {
  const s = line.trim();
  if (!s.startsWith("{")) return null;
  try {
    const o = JSON.parse(s) as { t?: unknown; x?: unknown };
    if (typeof o.t !== "string" || !["ready", "started", "stopped", "partial", "final", "done", "error"].includes(o.t)) return null;
    return { t: o.t as WinSttEvent["t"], x: typeof o.x === "string" ? o.x : "" } as WinSttEvent;
  } catch { return null; }
}

/** Lỗi của helper → lý do engine Windows không dùng được. */
export function winSttReason(msg: string): WinSttReason {
  const m = msg.toLowerCase();
  if (m.includes("privacy policy") || m.includes("0x80045509")) return "privacy";
  if (m.includes("lang-unavailable") || m.includes("compile:")) return "lang";
  if (m.includes("0xc00d36c4") || m.includes("0x80070005") || m.includes("microphone") || m.includes("audio capture")) return "mic";
  return "helper";
}
