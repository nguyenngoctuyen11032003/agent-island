import { join } from "node:path";
import { app, nativeImage } from "electron";
import { builtinOfKey } from "../core/app-identity";
import { appIcons as sourceIcons } from "./appicons";
import type { AppIconInfo } from "./aumid-icons";

/**
 * Ảnh cho các khóa icon không đến từ toast của app khác: logo của chính Agent Island và nơi agent đang chạy
 * (VS Code, app Claude, terminal) và logo Codex. Trả `undefined` khi khóa thuộc về một AUMID thường.
 */
export function builtinIcon(key: string): Promise<AppIconInfo> | undefined {
  const b = builtinOfKey(key);
  if (!b) return undefined;
  if (b === "island") {
    // Bản cài không mang thư mục build/: logo đi kèm ở resources (electron-builder.yml), như icon khay.
    const img = nativeImage.createFromPath(app.isPackaged ? join(process.resourcesPath, "icon.png") : join(__dirname, "../../../build", "icon.png"));
    return Promise.resolve(img.isEmpty() ? {} : { url: img.resize({ width: 64, height: 64, quality: "best" }).toDataURL() });
  }
  return sourceIcons().then((all) => (all[b] ? { url: all[b] } : {}));
}
