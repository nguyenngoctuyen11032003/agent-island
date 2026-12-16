import type { Activity, ArbiterResult } from "../core/activity";
import type { SessionView } from "../core/types";
import { counts, STATE_COLOR } from "./format";
import { Icon, StateIcon } from "./icons";
import { useT } from "./i18n";
import { Countdown } from "./Chips";
import { Wave } from "./Wave";
import { useArtColor } from "./art";
import { Cover, type MediaState } from "./MediaTab";
import { useAppIcons } from "./appIcons";
import type { AgentSource } from "../core/types";

/** Dữ liệu nhạc (có ảnh bìa) lấy từ snapshot, không gửi kèm hoạt động để giảm dung lượng IPC. */
let currentMedia: MediaState | undefined;
const artOf = (a: Activity) => (a.moduleId === "media" ? currentMedia ?? (a.data as MediaState | undefined) : undefined);

const TONE: Record<string, string> = { run: "#4aa3ff", wait: "#ffb020", done: "#3ddc84", warn: "#e8d36a", danger: "#ff6a6a", info: "var(--accent)" };
const LIVE_ICONS = new Set(["agent", "music", "mic", "camera", "focus"]);

/** Agent đang chạy: vòng xoay + vạch sóng, kèm số phiên — nhìn qua biết ngay bao nhiêu agent đang làm. */
function RunRing({ n, color }: { n: number; color: string }) {
  return (
    <span className="run-ring" style={{ color }} aria-label={`${n}`}>
      <span className="rr">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="10" className="rr-track" /><circle cx="12" cy="12" r="10" className="rr-arc" /></svg>
        <i /><i /><i />
      </span>
      <b>{n}</b>
    </span>
  );
}

/** Icon thật của nơi agent chạy (VS Code / app Claude / terminal), nếu lấy được. */
function SourceBadge({ src, size = 20 }: { src?: AgentSource; size?: number }) {
  const icons = useAppIcons();
  const url = src ? icons[src] : undefined;
  return url ? <img className="src-ic" src={url} alt="" width={size} height={size} draggable={false} /> : null;
}

function Left({ a, now }: { a: Activity; now: number }) {
  const media = artOf(a);
  const col = useArtColor(media?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number; sources?: AgentSource[] } | undefined) : undefined;
  if (a.moduleId === "agents" && a.key === "running") {
    return (
      <span className="pl" style={{ color: c }}>
        <RunRing n={d?.count ?? 1} color={c ?? "#4aa3ff"} />
        {d?.sources?.map((s) => <SourceBadge key={s} src={s} size={16} />)}
      </span>
    );
  }
  const app = d?.source ? <SourceBadge src={d.source} /> : null;
  return (
    <span className="pl" style={{ color: media ? "var(--fg)" : c }}>
      {media ? <Cover m={media} size={22} radius={6} /> : app ?? <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
      <span className="chip-text">{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>
    </span>
  );
}
function Right({ a, now, alone }: { a: Activity; now: number; alone: boolean }) {
  const icons = useAppIcons();
  const col = useArtColor(artOf(a)?.art);
  const c = col?.accent ?? TONE[a.summary.tone ?? "info"];
  const media = artOf(a);
  if (alone) return <Wave active={LIVE_ICONS.has(a.summary.icon)} color={c} bars={4} size={16} />;
  // Hoạt động phụ luôn gọn: chỉ icon (ảnh bìa / icon ứng dụng / vòng xoay + số), không chen tên dài vào chỗ hẹp.
  const d = a.moduleId === "agents" ? (a.data as { source?: AgentSource; count?: number } | undefined) : undefined;
  if (a.moduleId === "agents" && a.key === "running") return <span className="pr compact" title={a.summary.text}><RunRing n={d?.count ?? 1} color={c ?? "#4aa3ff"} /></span>;
  if (!a.summary.countdownTo) {
    return (
      <span className="pr compact" style={{ color: media ? "var(--fg)" : c }} title={a.summary.text}>
        {media ? <Cover m={media} size={22} radius={6} /> : d?.source && icons[d.source] ? <SourceBadge src={d.source} /> : <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
      </span>
    );
  }
  return (
    <span className="pr" style={{ color: media ? "var(--fg)" : c }}>
      <span className="chip-text">{a.summary.countdownTo ? <Countdown to={a.summary.countdownTo} now={now} /> : a.summary.text}</span>
      {media ? <Cover m={media} size={22} radius={6} /> : <span className="badge" style={{ background: `color-mix(in srgb, ${c} 22%, transparent)` }}><Icon name={a.summary.icon} size={13} /></span>}
    </span>
  );
}

/** Viên thuốc: trái = hoạt động chính, phải = hoạt động phụ hoặc sóng âm; không có gì thì chỉ còn vạch mờ (hoặc số agent). */
export function Pill({ arb, sessions, dnd, now, onOpen, media }: { arb: ArbiterResult; sessions: SessionView[]; dnd: boolean; now: number; onOpen(): void; media?: MediaState }) {
  currentMedia = media;
  const t = useT();
  const c = counts(sessions);
  return (
    <button className="pill" onClick={onOpen} aria-label="Agent Island">
      {arb.primary ? (
        <>
          <Left a={arb.primary} now={now} />
          <span className="pill-gap" />
          {arb.secondary ? <Right a={arb.secondary} now={now} alone={false} /> : (
            <>
              {/* Agent: ngoài việc đang chạy, luôn cho thấy cả số phiên chờ / đã xong */}
              {arb.primary.moduleId === "agents" && c.filter(([st]) => st !== "running").map(([st, n]) => (
                <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}><StateIcon state={st} size={12} /><b>{n}</b></span>
              ))}
              <Right a={arb.primary} now={now} alone />
            </>
          )}
          {arb.overflow > 0 && <span className="more">+{arb.overflow}</span>}
        </>
      ) : c.length === 0 ? (
        <span className="pill-empty" aria-hidden="true" />
      ) : (
        c.map(([st, n]) => (
          <span key={st} className="pill-count" title={t(st)} style={{ color: STATE_COLOR[st] }}>
            <StateIcon state={st} size={12} />
            <b>{n}</b>
          </span>
        ))
      )}
      {dnd && <Icon name="moon" size={11} />}
    </button>
  );
}
