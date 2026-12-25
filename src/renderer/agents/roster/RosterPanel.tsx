import { backgroundDesc, type AgentRoster, type RosterNeed, type RosterSession, type RosterUnit } from "../../../core/agent-roster";
import { Chip, EmptyState, List, ListItem } from "../../design";
import { duration } from "../../format";
import { RosterBadgeView, useRosterAnnouncer } from "./RosterBadge";
import { RosterIcon } from "./icons";
import { useRt, type Rt } from "./i18n";
import { badgeModel, iconOfReason, iconOfState, reasonText } from "./model";

export interface RosterPanelProps {
  roster: AgentRoster;
  /** Mốc "bây giờ" để tính thời gian chờ (mặc định roster.now). */
  now?: number;
  /** Nhấp một phiên/agent không cần duyệt: đưa người dùng tới phiên đó. */
  onFocusSession?(sessionId: string): void;
  /** Nhấp một agent cần bạn: mở yêu cầu để duyệt (người tích hợp nối vào hàng đợi quyền). Thiếu thì rơi về onFocusSession. */
  onReview?(need: RosterNeed): void;
}

const TONE = { needsYou: "warning", running: "accent", preparing: "neutral", done: "success", failed: "danger", silent: "neutral", idle: "neutral" } as const;

function unitSub(u: RosterUnit, rt: Rt, now: number): string {
  const bits: string[] = [];
  if (u.state === "needsYou" && u.reason) bits.push(reasonText(u.reason, rt), rt("waited", { t: duration(now - u.since) }));
  else if (u.state === "silent") bits.push(rt("silentHint", { t: duration(now - u.since) }));
  else if (u.awaitingChildren) bits.push(rt("awaitingChildren"));
  else if (u.background) bits.push(backgroundDesc(u.background) ? rt("awaitingBg", { desc: backgroundDesc(u.background) }) : rt("awaitingBgBare"));
  else if (u.action) bits.push(u.action);
  else if (u.description) bits.push(u.description);
  else if (u.state === "running" || u.state === "preparing") bits.push(rt("sinceRun", { t: duration(now - u.since) }));
  return bits.join(" · ");
}

function UnitRow({ u, session, rt, now, needOf, onFocusSession, onReview }: { u: RosterUnit; session: RosterSession; rt: Rt; now: number; needOf: Map<string, RosterNeed>; onFocusSession?: RosterPanelProps["onFocusSession"]; onReview?: RosterPanelProps["onReview"] }) {
  const need = needOf.get(u.key);
  const icon = u.state === "needsYou" && u.reason ? iconOfReason(u.reason) : iconOfState(u.state);
  const title = (
    <span className={`ros-row ros-s-${u.state}${u.reason ? ` ros-r-${u.reason}` : ""}`}>
      <RosterIcon name={icon} size={18} />
      <span className="ros-row-name">{u.kind === "main" ? rt("unitMain", { name: session.name }) : u.name}</span>
    </span>
  );
  const click = need && onReview ? () => onReview(need) : onFocusSession ? () => onFocusSession(u.sessionId) : undefined;
  return (
    <ListItem
      title={title}
      sub={unitSub(u, rt, now) || undefined}
      trailing={need ? <Chip tone="warning">{rt("review")}</Chip> : <Chip tone={TONE[u.state]}>{rt(u.state)}</Chip>}
      onClick={click}
    />
  );
}

/** Bảng roster: nhóm "Cần bạn" lên đầu, rồi từng phiên → agent chính + subagent kèm trạng thái. Thuần trình bày (nhận dữ liệu + callback). */
export function RosterPanelView({ roster, rt, now, onFocusSession, onReview, live }: RosterPanelProps & { rt: Rt; now: number; live?: { polite: string; assertive: string } }) {
  const needOf = new Map(roster.needs.map((n) => [n.key, n] as const));
  const model = badgeModel(roster, rt);
  if (roster.sessions.length === 0) return <EmptyState icon="agent" title={rt("emptyTitle")} />;
  return (
    <section className="ros-panel" aria-label={rt("panelTitle")}>
      <header className="ros-head">
        <RosterBadgeView model={model} variant="inline" live={live} />
        <span className="ros-summary">{rt("summaryLine", { active: roster.active, needs: roster.totals.needsYou, done: roster.totals.done })}</span>
      </header>
      {roster.needs.length > 0 && (
        <section className="ros-needs" aria-label={rt("sectionNeeds")}>
          <h3 className="ros-h"><RosterIcon name="permission" size={14} />{rt("sectionNeeds")}</h3>
          <List label={rt("needsListLabel")}>
            {roster.needs.map((n) => {
              const unit = roster.sessions.flatMap((s) => s.units).find((u) => u.key === n.key);
              const s = roster.sessions.find((x) => x.sessionId === n.sessionId);
              if (!unit || !s) return null;
              return <UnitRow key={n.key} u={{ ...unit, name: unit.kind === "main" ? s.name : `${s.name} · ${unit.name}` }} session={s} rt={rt} now={now} needOf={needOf} onFocusSession={onFocusSession} onReview={onReview} />;
            })}
          </List>
        </section>
      )}
      <section className="ros-sessions" aria-label={rt("sectionSessions")}>
        {roster.sessions.map((s) => (
          <div key={s.sessionId} className="ros-session">
            <h3 className={`ros-h ros-s-${s.state}`}>
              <span className="ros-h-name">{s.name}</span>
              {s.units.length > 1 && <span className="ros-h-count">{rt("subagentCount", { n: s.units.length - 1 })}</span>}
            </h3>
            <List label={rt("sessionListLabel", { name: s.name })}>
              {s.units.map((u) => <UnitRow key={u.key} u={u} session={s} rt={rt} now={now} needOf={needOf} onFocusSession={onFocusSession} onReview={onReview} />)}
            </List>
            {s.moreDone > 0 && <p className="ros-more">{rt("moreDone", { n: s.moreDone })}</p>}
          </div>
        ))}
      </section>
    </section>
  );
}

export function RosterPanel(p: RosterPanelProps) {
  const { rt } = useRt();
  const live = useRosterAnnouncer(p.roster, rt);
  return <RosterPanelView {...p} rt={rt} now={p.now ?? p.roster.now} live={live} />;
}
