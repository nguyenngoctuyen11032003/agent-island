import { createCueCenter, type CueCenter, type Quiet } from "../../core/cue-center";
import type { ChatCueEvent } from "../../core/cue-events";
import { safeSend } from "../integrate";
import { fragmentOf } from "../settings-fragments";
import soundFragment from "../settings-fragments/sound";
import { ctx, dnd } from "./context";

/**
 * Nối bộ điều phối âm báo (core/cue-center.ts) với app: cài đặt, Không làm phiền và kênh "news" của island.
 * Phần cần electron/hồ sơ (máy rảnh, toàn màn hình, hồ sơ ngữ cảnh) do index.ts gắn vào `cueEnv`.
 */
export const cueEnv = {
  profileSound: (): "normal" | "minimal" | "off" => "normal",
  idleMs: (): number => 0,
  fullscreen: (): boolean => false,
};

/** Chỗ cắm cho nguồn sự kiện không đi qua index.ts (chat của trợ lý). */
export const cueTaps = { chat: (_ev: ChatCueEvent): void => {} };

function quiet(): Quiet {
  const profile = cueEnv.profileSound();
  if (dnd() || profile === "off") return "all";
  return profile === "minimal" || cueEnv.fullscreen() ? "minimal" : "no";
}

export function createAppCues(): CueCenter {
  return createCueCenter({
    now: () => Date.now(),
    setTimer: (fn, ms) => { const t = setTimeout(fn, ms); (t as { unref?: () => void }).unref?.(); return t; },
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    prefs: () => ({ ...fragmentOf(ctx.settings, soundFragment), enabled: ctx.settings.sound }),
    quiet,
    idleMs: () => cueEnv.idleMs(),
    emit: (cue, volume) => safeSend(ctx.island, "news", { cue, volume }),
    cancel: (cue) => safeSend(ctx.island, "news", { cancel: cue }),
  });
}
