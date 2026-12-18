import { useContext } from "react";
import { LangContext, type Lang } from "../i18n";
import orbNs from "../i18n/orb";
import type { OrbProps } from "./model";
import { statusKeyOf } from "./model";

/** Chuỗi của Orb theo ngôn ngữ (không cần đăng ký namespace trong i18n.ts). */
export type OrbLabels = Record<keyof typeof orbNs.vi, string>;
export const orbLabels = (lang: Lang): OrbLabels => (lang === "en" ? orbNs.en : orbNs.vi);
export function useOrbLabels(): OrbLabels { return orbLabels(useContext(LangContext)); }

/** Nhãn đọc được cho trình đọc màn hình: "Mở Agent Island — Đang nghe — Cần xử lý ngay". */
export function orbAriaLabel(l: OrbLabels, p: Pick<OrbProps, "assistant" | "attention">): string {
  const parts: string[] = [l.open, l[statusKeyOf(p.assistant)]];
  if (p.attention > 0) parts.push(l[`attention${p.attention}` as "attention1"]);
  return parts.join(" — ");
}
