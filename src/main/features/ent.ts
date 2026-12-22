import { CHIPS_CHANNELS, GAME_CHANNELS, STUDY_CHANNELS, type BreakKind, type EntSettings } from "../../core/ent-types";
import { applySettings } from "../app/settings-apply";
import { bindEnt, entApi } from "../modules/ent";
import { fragmentOf, mergeFeatures } from "../settings-fragments";
import entFragment from "../settings-fragments/ent";
import type { FeatureContext } from "../ipc-registry";

/**
 * IPC "game:*", "chips:*", "study:*" (M5). Lớp mỏng: kiểm kiểu/độ dài mọi tham số rồi gọi module ở modules/ent.ts.
 * Module tắt/chưa chạy → trả giá trị rỗng/false, không ném.
 */
export const CHANNELS = { GAME_CHANNELS, CHIPS_CHANNELS, STUDY_CHANNELS };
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

  // Chip tiến độ
  ctx.handle("chips:state", () => entApi.chips.state());
  ctx.handle("chips:dismiss", (_e, id: unknown) => entApi.chips.dismiss(id));
  ctx.handle("chips:openDir", (_e, id: unknown) => entApi.chips.openDir(id));

  // Học tập
  const S = () => entApi.study.svc();
  const EMPTY = { subjects: [], todayFocusMsBySubject: {}, deadlines: [], dueCards: 0, totalCards: 0 };
  ctx.handle("study:state", () => S()?.state() ?? EMPTY);
  ctx.handle("study:setSubjects", (_e, v: unknown) => S()?.setSubjects(v) ?? false);
  ctx.handle("study:setActive", (_e, id: unknown) => S()?.setActive(id) ?? false);
  ctx.handle("study:importNotes", () => S()?.importNotes(entApi.study.notesDir()) ?? { added: 0 });
  ctx.handle("study:nextCard", () => S()?.nextCard() ?? null);
  ctx.handle("study:grade", (_e, id: unknown, g: unknown) => S()?.grade(id, g) ?? false);
  ctx.handle("study:addCard", (_e, q: unknown, a: unknown, subject?: unknown) => S()?.addCard(q, a, subject) ?? null);
  ctx.handle("study:removeCard", (_e, id: unknown) => S()?.removeCard(id) ?? false);
  ctx.handle("study:addDeadline", (_e, t: unknown, at: unknown, subject?: unknown) => S()?.addDeadline(t, at, subject) ?? false);
  ctx.handle("study:removeDeadline", (_e, key: unknown) => S()?.removeDeadline(key) ?? false);
}
