/**
 * Hình học FLIP cho IslandFrame (thuần, có test). Khung island luôn được DÀN BỐ ngay ở kích thước đích; khi đổi trạng thái,
 * ta đặt `scale(sx, sy)` = kích thước đang thấy / kích thước đích rồi chạy về 1 (chỉ transform). Bo góc được bù để đường cong
 * nhìn thấy luôn là `r` (không bị bẹt khi scale không đều).
 */
import type { IslandView } from "../../core/m7-types";
import { transitionKind } from "../../core/island-view";
import { SPRING } from "../design/tokens";

/** Chỉ nảy khi đổi cỡ NHỎ (viên thuốc ↔ hai bong bóng). */
const BOUNCE_MAX_PX = 160;
/**
 * Lò xo cho một lần đổi cỡ. SPRING.bubble vọt lố ~4%: với quãng 340 px (từ bung thu về bong bóng) là 14 px, viên thuốc co quá rồi phình lại,
 * nên quãng dài luôn dùng lò xo không vọt lố.
 */
export function springFor(from: IslandView, to: IslandView, distancePx: number) {
  if ((from === "bubbles" || to === "bubbles") && distancePx <= BOUNCE_MAX_PX) return SPRING.bubble;
  return transitionKind(from, to) === "far" || distancePx > BOUNCE_MAX_PX ? SPRING.smooth : SPRING.snappy;
}

export const MAX_SCALE = 24;
export const MIN_SCALE = 1 / MAX_SCALE;

const finite = (n: number, d: number) => (Number.isFinite(n) ? n : d);

/** Tỉ lệ ban đầu của FLIP: kích thước đang thấy / kích thước đích, kẹp trong [1/24, 24]; đích 0 hoặc rác → 1 (không FLIP). */
export function flipScale(visual: number, target: number): number {
  if (!(target > 0) || !Number.isFinite(visual) || !(visual > 0)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, visual / target));
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Bán kính (theo bố cục) để SAU khi scale (sx, sy) vẫn nhìn ra hình tròn bán kính `r`. */
export function correctedRadius(r: number, sx: number, sy: number): { rx: number; ry: number } {
  const x = Number.isFinite(sx) && sx > 0 ? sx : 1;
  const y = Number.isFinite(sy) && sy > 0 ? sy : 1;
  const rr = Math.max(0, finite(r, 0));
  return { rx: rr / x, ry: rr / y };
}

const n = (v: number) => Math.round(v * 100) / 100;

/** Giá trị `border-radius` (dạng "rx / ry"). `flatTop`: hai góc trên vuông (island dính mép trên màn hình). */
export function radiusCss(r: number, sx: number, sy: number, flatTop = false): string {
  const { rx, ry } = correctedRadius(r, sx, sy);
  return flatTop ? `0px 0px ${n(rx)}px ${n(rx)}px / 0px 0px ${n(ry)}px ${n(ry)}px` : `${n(rx)}px / ${n(ry)}px`;
}
