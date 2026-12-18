import { asArray, clampPct, isRecord, text } from "./reason";
import type { AudioApp, AudioOutput, AudioState, UnavailableReason } from "./types";

const MAX_APPS = 20;

export const audioUnavailable = (reason: UnavailableReason): AudioState => ({ status: "unavailable", reason, master: null, outputs: [], apps: [] });

/** Chuẩn hoá kết quả op "audio" của worker (Core Audio). */
export function parseAudio(raw: unknown): AudioState {
  if (!isRecord(raw)) return audioUnavailable("error");
  const outputs: AudioOutput[] = [];
  for (const o of asArray(raw.outputs)) {
    if (!isRecord(o)) continue;
    const id = text(o.id, 512);
    if (id) outputs.push({ id, name: text(o.name, 128) || text(o.desc, 128) || id, isDefault: o.isDefault === true });
  }
  const m = raw.master;
  const master = isRecord(m) ? { level: clampPct(m.level), muted: m.muted === true } : null;
  if (!master && outputs.length === 0) return audioUnavailable("no-output");

  // Một ứng dụng có thể có nhiều phiên (Chrome mỗi tab một phiên): gộp theo key (tên tiến trình).
  const apps = new Map<string, AudioApp>();
  for (const a of asArray(raw.apps)) {
    if (!isRecord(a)) continue;
    const key = text(a.key, 128).toLowerCase();
    if (!key) continue;
    const cur: AudioApp = { key, name: text(a.name, 128) || key, level: clampPct(a.level), muted: a.muted === true, canMute: a.canMute === true, active: a.active === true };
    const prev = apps.get(key);
    apps.set(key, prev ? { ...prev, level: Math.max(prev.level, cur.level), muted: prev.muted && cur.muted, canMute: prev.canMute && cur.canMute, active: prev.active || cur.active } : cur);
  }
  const order = (x: AudioApp) => (x.key === "system" ? 0 : x.active ? 2 : 1);
  const list = [...apps.values()].sort((a, b) => order(b) - order(a) || a.name.localeCompare(b.name)).slice(0, MAX_APPS);
  const out: AudioState = { status: "ok", master, outputs, apps: list, mic: isRecord(raw.mic) ? { muted: raw.mic.muted === true } : null };
  if (typeof raw.appsError === "string" && raw.appsError) out.appsError = true;
  return out;
}
