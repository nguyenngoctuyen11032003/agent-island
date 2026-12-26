// Khi nào phát tiếng gì: đọc khung của não, trả về các tiếng vừa tới lúc. Giới hạn tần suất ở đây nên không bao giờ thành tràng.
import { VOICE_FULL_ONLY, VOICE_GAP, type Voice } from "./voice";
import type { SymbiAct, SymbiFrame, SymbiSound } from "./types";

const ENTER: Partial<Record<SymbiAct, Voice>> = { grip: "grip", roar: "call", purr: "content", dizzy: "daze", sleep: "rest", wake: "wake", charge: "charge" };

/** `steps`: số bàn chân vừa chạm đất trong khung này (tiếng bước khớp đúng với hình) */
export function createCues(): (f: SymbiFrame, level: SymbiSound, now: number, steps?: number) => Voice[] {
  let last: SymbiAct = "idle";
  const at = new Map<Voice, number>();
  return (f, level, now, steps = 0) => {
    const want: Voice[] = [];
    if (f.act !== last) {
      if (last === "grip" || last === "charge") want.push("release");
      const v = ENTER[f.act];
      if (v) want.push(v);
      last = f.act;
    }
    if (f.hits.length) want.push("tap");
    if (f.act === "scroll" && Math.abs(f.spin) > 0.8) want.push("coil");
    if (steps > 0) want.push("step");
    if (level === "off") return [];
    return want.filter((v) => {
      if (level === "subtle" && VOICE_FULL_ONLY.has(v)) return false;
      if (now - (at.get(v) ?? -Infinity) < VOICE_GAP[v]) return false;
      at.set(v, now);
      return true;
    });
  };
}
