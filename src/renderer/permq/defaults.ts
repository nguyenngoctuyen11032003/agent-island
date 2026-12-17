import type { AgentsSettings, AlwaysChoice } from "../../core/agent-types";
import type { Snapshot } from "../../core/types";

/** Phạm vi + hạn mặc định đề nghị khi bấm "Luôn cho phép" (Cài đặt › Agent). Thiếu cài đặt → để PermQueue dùng mặc định của nó. */
export function permDefaults(snap: Pick<Snapshot, "settings">): Partial<AlwaysChoice> {
  const r = (snap.settings.features?.agents as Partial<AgentsSettings> | undefined)?.rules;
  return r ? { scope: r.defaultScope, expiry: r.defaultExpiry } : {};
}
