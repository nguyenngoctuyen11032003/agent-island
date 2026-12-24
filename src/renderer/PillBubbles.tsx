// Island thu gọn ở dạng tách đôi: viên chính + bong bóng phụ theo `composePill`, giữ đủ thứ viên gộp có (nhạc ⏯ ⏭ / cuộn âm lượng,
// dấu agent, +k, trăng, hồ sơ, hộp thư). Cơ chế tách, chuyển động và nút là của BubblePair; ở đây chỉ dựng nội dung.
import { useState, type ReactNode } from "react";
import type { Activity } from "../core/activity";
import type { AgentBoard } from "../core/agent-board";
import type { AgentRoster } from "../core/agent-roster";
import { marksActivity, type AgentMark, type PillComposition } from "../core/pill-compose";
import { CountRing } from "./agents/roster";
import { useRt } from "./agents/roster/i18n";
import { badgeFromBoard, badgeModel } from "./agents/roster/model";
import { RosterBadgeView } from "./agents/roster/RosterBadge";
import { Icon } from "./icons";
import { BubblePair } from "./island/BubblePair";
import { releaseHold } from "./live-motion";
import type { MediaState } from "./MediaTab";
import { useNotesT } from "./notes/use-notes-t";
import { bubbleBody, extraRings, markChips, marksModel } from "./Pill";
import { useMusicControls } from "./pill-music";

export interface PillBubblesProps {
  /** Đã đổi chỗ sẵn nếu người dùng bấm bong bóng phụ (swapPill). Phải có `headline` và `satellite`. */
  comp: PillComposition;
  media?: MediaState;
  roster?: AgentRoster;
  board?: AgentBoard;
  now: number;
  /** Chip hộp thư và huy hiệu hồ sơ (cùng thành phần với viên gộp). */
  mail?: ReactNode;
  profile?: ReactNode;
  /** Chấm đang ghi âm: khi tách nó nằm trong bong bóng chính, không đè lên bong bóng phụ. */
  rec?: ReactNode;
  /** Pin yếu / ép tiết kiệm: dừng chỉ báo đang sống. */
  savingHard?: boolean;
  onOpen(a: Activity): void;
  onSwap(): void;
  onOpenInbox(): void;
  onOpenAgents(): void;
}

const isMusic = (a: Activity) => a.moduleId === "media";
const isMarks = (a: Activity) => a.moduleId === "agents" && a.key === "marks";

export function PillBubbles({ comp, media, roster, board, now, mail, profile, rec, savingHard = false, onOpen, onSwap, onOpenInbox, onOpenAgents }: PillBubblesProps) {
  const { rt } = useRt();
  const tn = useNotesT();
  const [hovered, setHovered] = useState(false);
  const music = useMusicControls(media, comp.music && !!media, hovered);
  const head = comp.headline, sat = comp.satellite;
  if (!head || !sat) return null;
  const model = board ? badgeFromBoard(board, rt) : roster ? badgeModel(roster, rt) : undefined;
  const chipsOf = (marks: AgentMark[]) => markChips(model, marks, rt);
  const secondary = sat.activity ?? marksActivity(sat.marks!);
  const { agents, more } = comp.accessories;
  // Phiên mở sẵn chưa giao việc: vòng riêng ở bong bóng chính (không phải dấu agent của composePill).
  const idle = extraRings(roster, board).idle;
  const mailOn = comp.accessories.mail && mail;

  const extras = agents.length || idle > 0 || more > 0 || comp.showMoon || (comp.showProfile && profile) || mailOn || rec ? (
    <span className="iv-bubble-extra">
      {comp.showProfile && profile}
      {agents.length > 0 && <span className="iv-bubble-marks"><RosterBadgeView model={marksModel(chipsOf(agents))} variant="pill" /></span>}
      {idle > 0 && <CountRing kind="idle" count={idle} compact />}
      {more > 0 && <span className="iv-bubble-more">+{more}</span>}
      {comp.showMoon && <Icon name="moon" size={14} />}
      {mailOn}
      {rec}
    </span>
  ) : null;

  // Bong bóng dấu agent: một vòng đếm thì là hình tròn (như vòng đang chạy), còn lại là viên ngắn chứa tối đa hai dấu.
  const marksBody = (marks: AgentMark[]) => {
    const chips = chipsOf(marks);
    const only = chips.length === 1 ? chips[0]! : undefined;
    return only && (only.kind === "running" || only.kind === "done")
      ? <span className="iv-bubble-art" data-kind={only.kind}><CountRing kind={only.kind} count={only.count} compact /></span>
      : <span className="iv-bubble-marks"><RosterBadgeView model={marksModel(chips)} variant="pill" /></span>;
  };

  return (
    <BubblePair
      primary={head}
      secondary={secondary}
      secondaryOpens={!sat.activity}
      className={savingHard ? "is-still" : undefined}
      onActivate={(a, role, el) => {
        if (role === "secondary" || el?.closest(".iv-bubble-marks")) onOpenAgents();
        else if (el?.closest(".inb-pill")) onOpenInbox();
        else onOpen(a);
      }}
      onSwap={onSwap}
      groupProps={{ onPointerEnter: () => setHovered(true), onPointerLeave: () => { setHovered(false); releaseHold(); } }}
      bubbleProps={(a) => (isMusic(a) && comp.music ? { onPointerMove: music.onPointerMove, onWheel: music.onWheel, "data-gesture-zone": "music" } : undefined)}
      renderBubble={(a, role) => (isMarks(a) ? marksBody(sat.marks!) : bubbleBody(a, role, media, roster, board, { now, extras, music: isMusic(a) && media ? music : undefined, quietTitle: comp.quietTitle }))}
      label={(a) => (isMarks(a) ? marksModel(chipsOf(sat.marks!)).aria : a.summary.text || undefined)}
      // Nội dung trong nút không được đọc: dấu agent (kể cả dấu không đủ chỗ vẽ) và số việc còn lại nằm trong nhãn của bong bóng chính.
      describe={(_a, role) => (role === "primary" ? [model?.chips.length ? model.aria : "", idle > 0 ? rt("ariaIdle", { n: idle }) : "", more > 0 ? `+${more}` : "", rec ? tn("recordingDot") : ""].filter(Boolean).join(", ") || undefined : undefined)}
    />
  );
}
