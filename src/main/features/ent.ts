import { GAME_CHANNELS, type BreakKind, type EntSettings } from "../../core/ent-types";
import { applySettings } from "../app/settings-apply";
import { bindEnt, entApi } from "../modules/ent";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import entFragment from "../settings-fragments/ent";
import type { FeatureContext } from "../ipc-registry";

/**
 * IPC "game:*" (M5). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi module ở modules/ent.ts.
 * Module tắt/chưa chạy → trả giá trị rỗng/false, không ném.
 */
export const CHANNELS = { GAME_CHANNELS };
const KINDS = new Set<string>(["water", "eyes", "rest"]);
const isKind = (v: unknown): v is BreakKind => typeof v === "string" && KINDS.has(v);
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

export function register(ctx: FeatureContext): void {
  const patch = (p: Partial<EntSettings>): EntSettings => {
    const cur = ctx.settings();
    const features = mergeFeatures(cur.features, { ent: p });
    void applySettings({ ...cur, features });
    return fragmentOf({ features }, entFragment);
  };
  bindEnt({ broadcast: (ch, d) => ctx.broadcast(ch, d), patchSettings: patch });
  ctx.onSettings((next, prev) => { if (fragmentOf(next, entFragment) !== fragmentOf(prev, entFragment)) entApi.applySettings(); });
  setTimeout(() => entApi.applySettings(), 0);

  // Game
  ctx.handle("game:state", () => entApi.game.state());
  ctx.handle("game:hud", (_e, on: unknown) => typeof on === "boolean" && entApi.game.hud(on));
  ctx.handle("game:snoozeBreak", (_e, k: unknown, min: unknown) => isKind(k) && num(min, 1, 120) !== undefined && entApi.game.snoozeBreak(k, Math.round(min as number)));
  ctx.handle("game:doneBreak", (_e, k: unknown) => isKind(k) && entApi.game.doneBreak(k));
  ctx.handle("game:history", () => entApi.game.history());
  ctx.handle("game:clearHistory", () => entApi.game.clearHistory());

}
