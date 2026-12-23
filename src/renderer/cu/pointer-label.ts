// Nhãn của dấu chỉ vị trí (thuần): tên việc + tên nút, kèm "chờ bạn cho phép" và số bước của lô. Chuỗi ở i18n/cu.ts (ptr_*).
import type { PointerView } from "../../core/cu/pointer";
import { fill } from "./model";
import type { CuT } from "./i18n";

export function pointerLabel(v: Pick<PointerView, "phase" | "verb" | "name" | "step">, t: CuT): string {
  let s = t(`cu.ptr_${v.verb}`);
  if (v.name) s = fill(t("cu.ptr_named"), { v: s, name: v.name });
  if (v.phase === "wait") s = fill(t("cu.ptr_wait"), { t: s });
  return v.step ? fill(t("cu.ptr_step"), { t: s, i: v.step.i, n: v.step.n }) : s;
}
