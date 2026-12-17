// Mô hình thuần của HUD game, nhắc nghỉ, tóm tắt thời gian chơi. Test: tests/ent-ui/game-model.test.ts.
import type { BreakKind, GameHudData, GameState } from "../../core/ent-types";
import type { Lang } from "../i18n";
import { decimal, hoursMinutes } from "./format";

export type HudKey = "cpu" | "cpuTemp" | "gpu" | "gpuTemp" | "ramPct" | "vramPct" | "fps";
export interface HudRow { key: HudKey; /** Chuỗi đã định dạng: "42%" hoặc "68 °C" hoặc "60". */ value: string; /** 0..100 nếu là phần trăm (vẽ thanh). */ pct?: number; /** Nguồn số (mã trong `sources`), nếu main khai báo. */ source?: string }

const ORDER: readonly HudKey[] = ["cpu", "cpuTemp", "gpu", "gpuTemp", "ramPct", "vramPct", "fps"];
const ALIAS: Partial<Record<HudKey, string>> = { cpuTemp: "cpu", gpuTemp: "gpu", ramPct: "ram", vramPct: "vram" };
const isTemp = (k: HudKey) => k === "cpuTemp" || k === "gpuTemp";

/** Giá trị hợp lệ để hiển thị. Trường thiếu/NaN/ngoài khoảng → null để ẨN (không hiện "0" hay "--" bịa). Nhiệt độ ≤ 0 coi là không đọc được. */
export function hudValue(key: HudKey, v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (key === "fps") return v > 0 ? v : null;
  if (isTemp(key)) return v > 0 && v <= 150 ? v : null;
  return v >= 0 && v <= 100 ? v : null;
}

export function hudRows(hud: GameHudData | undefined | null, lang: Lang): HudRow[] {
  if (!hud) return [];
  const rows: HudRow[] = [];
  for (const key of ORDER) {
    const v = hudValue(key, hud[key]);
    if (v === null) continue;
    const row: HudRow = { key, value: key === "fps" ? String(Math.round(v)) : isTemp(key) ? `${decimal(v, 0, lang)} °C` : `${decimal(v, 0, lang)}%` };
    if (!isTemp(key) && key !== "fps") row.pct = v;
    const src = hud.sources?.[key] ?? hud.sources?.[ALIAS[key] ?? ""];
    if (typeof src === "string" && src) row.source = src;
    rows.push(row);
  }
  return rows;
}

/** Nhóm các hàng theo nguồn để ghi chú "Nguồn: …" đúng với những số đang hiện (nguồn của số bị ẩn không được nhắc). */
export function hudSources(rows: readonly HudRow[]): Array<{ source: string; keys: HudKey[] }> {
  const m = new Map<string, HudKey[]>();
  for (const r of rows) if (r.source) m.set(r.source, [...(m.get(r.source) ?? []), r.key]);
  return [...m].map(([source, keys]) => ({ source, keys }));
}

/** Có hiện dòng "FPS chưa hỗ trợ": chỉ khi KHÔNG có số fps thật. */
export const fpsUnsupported = (hud: GameHudData | undefined | null) => hudValue("fps", hud?.fps) === null;

export interface BreakItem { kind: BreakKind; dueAt: number; /** Số phút đã quá hạn (0 nếu vừa đến). */ overdueMin: number }
export const SNOOZE_MINUTES = [5, 10] as const;

/** Nhắc nghỉ hiện thẻ: chỉ khi KHÔNG đang chơi và có việc đến hạn; việc đến hạn sớm hơn lên trước, mỗi loại một thẻ. */
export function dueBreaks(game: Pick<GameState, "inGame" | "breaks"> | null | undefined, now: number, hidden: ReadonlySet<BreakKind> = new Set()): BreakItem[] {
  if (!game || game.inGame) return [];
  const seen = new Set<BreakKind>();
  return [...game.breaks].sort((a, b) => a.dueAt - b.dueAt).flatMap((b) => {
    if (seen.has(b.kind) || hidden.has(b.kind)) return [];
    seen.add(b.kind);
    return [{ kind: b.kind, dueAt: b.dueAt, overdueMin: Math.max(0, Math.floor((now - b.dueAt) / 60_000)) }];
  });
}

/** Số giờ/phút của thời gian chơi; dưới 1 phút → null (không hiện "0 giờ 0 phút"). */
export const playParts = (ms: number) => hoursMinutes(ms);
