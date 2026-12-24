import { useRef, useState } from "react";
import { useListMotion } from "./design/list-motion";
import type { Snapshot } from "../core/types";
import { heldOrder, heldRows } from "../core/held-rows";
import { HeldRegion, useHeld, useHover } from "./hold";
import { PermQueue, useQueueLatch, Countdown as PermCountdown } from "./permq/PermQueue";
import { windowActions } from "./permq/actions";
import { permDefaults } from "./permq/defaults";
import { useTq } from "./permq/i18n";
import { MediaCard, type MediaState } from "./MediaTab";
import { PermCard } from "./Notice";
import type { View } from "./Expanded";
import { Countdown } from "./Chips";
import { duration } from "./format";
import { useRoster } from "./agents/roster";
import { avatarState, iconSource, placeText, statusLine, timeText, useBoard } from "./agents/board/model";
import { focusMessage, focusSession } from "./agents/focus";
import { useBt } from "./agents/board/i18n";
import { useT } from "./i18n";
import { isRealKey } from "./i18n/ime";
import { AgentAvatar, FocusIcon, Icon } from "./icons";
import type { SystemState } from "./SystemTab";
import { Wave } from "./Wave";
import { Ticks } from "./viz";
import { PauseSummaryCard } from "./ent";

interface Pomo { mode: "idle" | "focus" | "break" | "timer"; endsAt: number; totalMs: number; label?: string }
interface Sched { items: Array<{ id: number; kind: string; at: number; text: string; repeat: string }>; due: Array<{ id: number; kind: string; text: string; firedAt: number; late: boolean; answer?: string; pending?: boolean }> }
interface CallData { apps: Array<{ app: string; kind: "mic" | "cam"; since: number }> }

/** Hàng/thẻ bấm được cũng mở được bằng bàn phím (Enter/Space); phím từ nút con bên trong thì để nút con xử lý. */
const pressable = (go: () => void) => ({
  role: "button", tabIndex: 0, onClick: go,
  onKeyDown: (e: React.KeyboardEvent) => { if (e.target !== e.currentTarget || e.repeat || !(e.key === " " || isRealKey(e))) return; e.preventDefault(); go(); },
});

/** Trang chủ: chỉ gồm các thẻ đang có dữ liệu thật. Không có gì thì chỉ có đồng hồ và gợi ý. */
export function Home({ snap, now, openView, setToast }: { snap: Snapshot; now: number; openView(v: View, detailId?: string): void; setToast?(m: string): void }) {
  const t = useT();
  const roster = useRoster(snap);
  const board = useBoard(snap, roster);
  const { bt } = useBt();
  const { t: tq } = useTq();
  const lang = snap.settings.language;
  const mods = snap.settings.modules;
  const on = (id: string) => mods[id] !== false;
  const mediaRaw = on("media") ? (snap.data.media as MediaState | undefined) : undefined;
  // Tạm dừng quá 10 phút thì coi như xong, ẩn thẻ (phát lại sẽ tự hiện).
  const media = mediaRaw && (mediaRaw.status === "Playing" || now - mediaRaw.at < 600_000) ? mediaRaw : undefined;
  const call = on("calls") ? (snap.data.calls as CallData | undefined) : undefined;
  const pomo = on("pomodoro") ? (snap.data.pomodoro as Pomo | undefined) : undefined;
  const sched = snap.data.schedule as Sched | undefined;
  const sys = on("system") ? (snap.data.system as SystemState | undefined) : undefined;

  // Phiên chính theo thứ tự ưu tiên của bảng (cần bạn > đang chạy > xong): agent phụ và phiên chạy nền không chiếm chỗ.
  const live = on("agents") ? board.items : [];
  // AG-06: đang trỏ vào danh sách thì hàng không đổi chỗ và không có thẻ quyền nào chen lên trên (thanh báo ở đầu trang lo phần nhìn thấy).
  const [overList, listHover] = useHover();
  const [overCard, cardHover] = useHover();
  const perms = useHeld(on("agents") ? snap.permissions : [], overList, overCard);
  const queued = useQueueLatch(perms.length);
  // Số hàng phiên giữ nguyên suốt lần mở trang: dock nằm dưới thẻ này, thêm/bớt phiên không được đẩy nút chạy dưới con trỏ.
  const rowsRef = useRef(0);
  const rows = (rowsRef.current = heldRows(rowsRef.current, live.length));
  const lastRows = useRef<typeof live>([]);
  const shown = heldOrder(overList ? lastRows.current : null, live, (i) => i.sessionId).slice(0, rows);
  lastRows.current = shown.map((r) => r.item);
  // Phiên không có hàng (ngoài 4 hàng đầu, hoặc vừa nổi lên trong lúc đang giữ) mà cần bạn: "+N" phải nói ra.
  const visible = new Set(shown.filter((r) => !r.gone).map((r) => r.item.sessionId));
  const more = live.filter((i) => !visible.has(i.sessionId));
  const rowsEl = useRef<HTMLUListElement>(null);
  useListMotion(rowsEl, shown.map((r) => r.item.sessionId).join());
  const sysAlert = !!sys && (sys as SystemState & { hot?: boolean }).hot === true;
  const nextSched = sched?.items.slice().sort((a, b) => a.at - b.at)[0];
  const due = sched?.due ?? [];
  const inCall = !!call && call.apps.length > 0;
  const timer = !!pomo && pomo.mode !== "idle";

  const cards = [due.length, perms.length, rows, media ? 1 : 0, inCall ? 1 : 0, timer ? 1 : 0, sysAlert ? 1 : 0, nextSched ? 1 : 0].reduce((a, b) => a + b, 0);

  const [jumping, setJumping] = useState<string | null>(null);
  const focus = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (jumping) return;
    setJumping(id);
    const m = focusMessage(await focusSession(id), lang);
    setJumping(null);
    if (m) setToast?.(m);
  };

  if (cards === 0) {
    const d = new Date(now);
    return (
      <div className="home-empty">
        <div className="clock">{d.toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div>
        <div className="sub">{d.toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", { weekday: "long", day: "numeric", month: "long" })}</div>
        <Ticks value={(d.getHours() * 60 + d.getMinutes()) / 1440} n={48} tall />
        <div className="hint">{t("nothingNow")}</div>
        <div className="home-quick">
          {on("assistant") && <button type="button" className="chip-btn" onClick={() => openView("assistant")}><Icon name="chat" size={14} />{t("ask")}</button>}
          {on("pomodoro") && <button type="button" className="chip-btn" onClick={() => openView("timer")}><Icon name="timer" size={14} />{t("pomodoro")}</button>}
          {on("notes") && <button type="button" className="chip-btn" onClick={() => openView("notes")}><Icon name="note" size={14} />{t("notes")}</button>}
        </div>
      </div>
    );
  }

  return (
    <div className="home">
      {snap.profile?.primary.id === "movie" && (
        <PauseSummaryCard enabled={(snap.settings.features.ent as { movie?: { summaryOnPause?: boolean } } | undefined)?.movie?.summaryOnPause === true}
          paused={mediaRaw?.status === "Paused"} pausedMs={mediaRaw?.status === "Paused" ? now - mediaRaw.at : 0} count={snap.profile.hiddenCount} onOpenInbox={() => openView("inbox")} />
      )}
      {due.map((d) => (
        <section key={`${d.id}-${d.firedAt}`} className="card due-card">
          <div className="row-line">
            <span className="gicon warn"><Icon name={d.kind === "ask" ? "sparkle" : "bell"} size={16} /></span>
            <div className="grow"><div className="title sens">{d.text}</div>{d.late && <div className="sub">{t("late")} · {new Date(d.firedAt).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" })}</div>}</div>
            <button className="btn primary small" onClick={() => window.island.invoke("schedule:dismiss", d.id, d.firedAt)}>{t("dueDone")}</button>
          </div>
          {d.kind === "ask" && (d.pending ? <span className="dots"><i /><i /><i /></span> : d.answer && <div className="answer sens">{d.answer}</div>)}
        </section>
      ))}

      {/* AG-11: từ 2 yêu cầu là MỘT thẻ hàng đợi (như thông báo và tab Agent), danh sách phiên không bị đẩy khỏi màn. */}
      <HeldRegion held={overList}>
        {!queued ? perms.map((p) => (
          <section key={p.id} className="card perm-card" {...cardHover}>
            <div className="title">{snap.sessions.find((x) => x.id === p.sessionId)?.displayName ?? "?"}: {p.tool}</div>
            <PermCard perm={p} defaults={permDefaults(snap)} now={now} />
            <PermCountdown perm={p} now={now} t={tq} />
          </section>
        )) : (
          <section key="queue" className="card perm-card" {...cardHover}><PermQueue perms={[...perms]} sessions={snap.sessions} defaults={permDefaults(snap)} now={now} {...windowActions()} /></section>
        )}
      </HeldRegion>

      {inCall && (
        <section className="card call-card">
          <div className="row-line">
            <span className="gicon danger pulse"><Icon name={call!.apps.some((a) => a.kind === "cam") ? "camera" : "mic"} size={16} /></span>
            <div className="grow"><div className="title">{t("callNow")}</div><div className="sub">{[...new Set(call!.apps.map((a) => a.app))].join(", ")} · {t("dnd")}</div></div>
            <span className="time">{duration(now - Math.min(...call!.apps.map((a) => a.since)))}</span>
            <Wave active color="var(--ai-danger)" bars={4} size={18} />
          </div>
        </section>
      )}

      {media && <MediaCard m={media} now={now} />}

      {timer && pomo && (
        <section className={`card timer-card ${pomo.mode}`}>
          <div className="tc-top">
            <span className="tc-lbl"><Icon name={pomo.mode === "focus" ? "focus" : pomo.mode === "break" ? "coffee" : "timer"} size={14} />{pomo.mode === "focus" ? t("pomodoro") : pomo.mode === "break" ? t("startBreak") : pomo.label ?? t("timer")}</span>
            <span className="big-time"><Countdown to={pomo.endsAt} now={now} /></span>
          </div>
          <Ticks value={1 - (pomo.endsAt - now) / pomo.totalMs} n={48} tall />
          <button className="btn small tc-stop" onClick={() => window.island.invoke("pomodoro:cancel")}><Icon name="stop" size={12} />{t("cancel")}</button>
        </section>
      )}

      {rows > 0 && (
        <section className="card agents-card" {...listHover}>
          <div className="card-head"><Icon name="agent" size={14} /><span>{t("agents")}</span>
            <span className="lz-strip" aria-hidden="true">{live.slice(0, 12).map((it) => <i key={it.sessionId} className={it.status} />)}</span><span className="grow" />{more.length > 0 && <span className={`sub${more.some((i) => i.status === "needs") ? " needs-more" : ""}`}>+{more.length}</span>}<button className="link ab-all" onClick={() => openView("agents")}>{t("seeAll")}</button></div>
          <ul className="rows" ref={rowsEl}>
            {shown.map(({ item: it, gone }) => {
              const line = statusLine(it, bt);
              const st = avatarState(it);
              return (
                <li key={it.sessionId} data-lm={it.sessionId} className={`row agent-row ${st}`} style={gone ? { visibility: "hidden", pointerEvents: "none" } : undefined} {...pressable(() => openView("agents", it.sessionId))}>
                  <AgentAvatar state={st} label={bt(it.status === "needs" ? "needs" : it.status)} source={iconSource(it)} />
                  <div className="grow">
                    <div className="title"><span className="nm">{it.dup ? `${it.name} #${it.dup}` : it.name}</span><span className="src">{placeText(it, lang)}</span></div>
                    <div className="sub sens">{line.text ? `${line.head} · ${line.text}` : line.head}</div>
                  </div>
                  <span className="time">{timeText(it, now, bt)}</span>
                  <button className="icon-btn round" onClick={(e) => void focus(it.sessionId, e)} aria-busy={jumping === it.sessionId} title={bt("jump")} aria-label={bt("jumpAria", { name: it.name })}>{jumping === it.sessionId ? <span className="ai-spin" aria-hidden="true" /> : <FocusIcon size={16} />}</button>
                </li>
              );
            })}
            {Array.from({ length: Math.max(0, rows - shown.length) }, (_, i) => (
              <li key={`empty-${i}`} className="row agent-row row-empty" aria-hidden="true" style={{ visibility: "hidden", pointerEvents: "none" }}>
                <AgentAvatar state="idle" label="" />
                <div className="grow"><div className="title">&nbsp;</div><div className="sub">&nbsp;</div></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sysAlert && sys && (
        <section className="card sys-card" {...pressable(() => openView("system"))}>
          <div className="row-line">
            <span className="gicon danger"><Icon name="system" size={16} /></span>
            <div className="grow"><div className="title">{t("system")}</div><div className="sub">CPU {sys.cpu}% · RAM {sys.ramUsedPct}%{sys.battery ? ` · ${t("battery")} ${sys.battery.pct}%` : ""}</div></div>
            <Icon name="chev" size={14} />
          </div>
        </section>
      )}

      {nextSched && (
        <section className="card mini-card" {...pressable(() => openView("timer"))}>
          <span className="gicon"><Icon name="calendar" size={16} /></span>
          <div className="grow"><div className="sub">{t("upcoming")}</div><div className="title">{new Date(nextSched.at).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" })} · <span className="sens">{nextSched.text}</span></div></div>
        </section>
      )}
    </div>
  );
}
