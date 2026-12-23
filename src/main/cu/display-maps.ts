import { screen } from "electron";
import type { DisplayMap } from "../../core/cu";

/** Mọi màn hình theo hai hệ toạ độ: pixel vật lý (helper, ảnh chụp) và DIP (cửa sổ Electron). */
export function displayMaps(): DisplayMap[] {
  return screen.getAllDisplays().map((d) => {
    const r = screen.dipToScreenRect(null, d.bounds);
    return { phys: { x: r.x, y: r.y, width: r.width, height: r.height }, dip: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height } };
  });
}
