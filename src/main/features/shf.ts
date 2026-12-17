import { shell } from "electron";
import type { FeatureContext } from "../ipc-registry";
import type { Settings } from "../settings";
import { fragmentOf } from "../settings-fragments";
import shelfFragment from "../settings-fragments/shelf";
import { shelf } from "../app/context";
import { registerShf } from "../shelf/feature";

/**
 * Feature "shf" (M8, Prompt 12.4: Shelf kéo thả). Tiền tố IPC `shf:`, nhóm kênh SHF_CHANNELS (core/m8-types.ts).
 * Toàn bộ logic ở src/main/shelf/feature.ts (test được không cần electron). Kéo ra vẫn bằng `shelf:drag` (app/ipc-shelf.ts).
 * Nối cài đặt `settings.features.shelf` vào Shelf; cài đặt đổi thì tính lại hạn các bản sao.
 */
export function register(f: FeatureContext): void {
  const fragment = (s: Settings) => fragmentOf(s, shelfFragment);
  const cfg = () => fragment(f.settings());
  shelf.configure({ settings: cfg });
  registerShf(f, { shelf, fragment, vi: () => f.settings().language === "vi", reveal: (p) => shell.showItemInFolder(p) });
}
