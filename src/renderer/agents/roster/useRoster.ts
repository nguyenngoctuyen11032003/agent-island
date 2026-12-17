import { useMemo } from "react";
import type { AgentRoster } from "../../../core/agent-roster";
import type { Snapshot } from "../../../core/types";
import { pickRoster } from "./model";

/** Roster của snapshot hiện tại (`data.roster` của main, hoặc tự dựng từ phiên + yêu cầu quyền nếu thiếu). `snapshot` có thể chưa có. */
export function useRoster(snapshot: Pick<Snapshot, "sessions" | "permissions" | "now" | "data"> | undefined): AgentRoster {
  return useMemo(() => pickRoster(snapshot), [snapshot]);
}
