import { QT_CHANNELS } from "../../core/m8-types";
import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import quickFragment, { DEFAULT_QUICK_X } from "../settings-fragments/quick";
import type { QuickSettingsX } from "../../core/quick-types";
import { createElectronDeps } from "../quick/electron-deps";
import { createQuickService, type QuickDeps } from "../quick/service";

/**
 * Feature "qt" (M8, Prompt 12.5: Công cụ nhanh). Kênh `qt:` (QT_CHANNELS trong core/m8-types.ts):
 * list · run(id, args?) · convert(q) · clocks() · pickColor(hex?) · capture(opts?).
 * Mọi tham số là `unknown`, kiểm chặt trong quick/service.ts. Công cụ chưa bật (QuickSettings.enabled) từ chối chạy.
 * Không timer, không tiến trình nền: chỉ làm việc khi renderer gọi (người dùng bấm).
 */
export const CHANNELS = QT_CHANNELS;

/** Phần do người tích hợp nối (xem NOTES/tools-quick.md): bộ đổi đơn vị của Launcher, nguồn repo khác. */
const bound: Partial<Pick<QuickDeps, "convert" | "recentRepos">> = {};
export function bindQuickDeps(p: Partial<Pick<QuickDeps, "convert" | "recentRepos">>): void { Object.assign(bound, p); }

export function register(f: FeatureContext): void {
  const base = createElectronDeps((m) => f.log(m));
  // Đọc `bound` mỗi lần gọi để bindQuickDeps gọi SAU register vẫn có tác dụng.
  const deps: QuickDeps = {
    ...base,
    get convert() { return bound.convert; },
    recentRepos: () => (bound.recentRepos ?? base.recentRepos!)(),
  };
  const svc = createQuickService(deps);
  const cfg = (): QuickSettingsX => ({ ...DEFAULT_QUICK_X, ...fragmentOf(f.settings(), quickFragment) });

  f.handle("qt:list", () => svc.list(cfg()));
  f.handle("qt:run", (_e, id: unknown, args?: unknown) => svc.run(cfg(), id, args));
  f.handle("qt:convert", (_e, q: unknown) => svc.convert(cfg(), q));
  f.handle("qt:clocks", () => svc.clocks(cfg()));
  f.handle("qt:pickColor", (_e, hex?: unknown) => svc.pickColor(cfg(), hex));
  f.handle("qt:capture", (_e, opts?: unknown) => svc.capture(cfg(), opts));
}
