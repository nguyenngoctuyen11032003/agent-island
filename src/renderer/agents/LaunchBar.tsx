// Thanh giao việc của tab Agent: ô nhập + hàng chip (agent, thư mục, phiên, model). Menu mở NGAY TRONG thanh nên không bị khung island cắt.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LaunchTargets } from "../../core/agent-types";
import type { ModelInfo } from "../../core/provider-types";
import { getModels } from "../assistant/transport";
import { setHold } from "../holds";
import { useT } from "../i18n";
import { isImeKey, isRealKey } from "../i18n/ime";
import { Icon } from "../icons";
import { useKeyboardGrab } from "../keyboard";
import { agentxApi } from "./client";
import { ageText } from "./format";
import { useTe } from "./i18n";
import { folderOf, foldersFor, loadPick, modelsFor, optionsOf, sanitizeTargets, savePick, sessionsFor, shortPath, type LaunchAgentId, type LaunchChoice } from "./launch-model";
import { launchText, type LaunchRes } from "./launch-msg";

type MenuId = "agent" | "folder" | "session" | "model";
interface Opt { id: string; label: string; hint?: string; icon: string; on: boolean; sens?: boolean; pick(): void }
const AGENT_NAME = { claude: "Claude", codex: "Codex" } as const;

/** Danh sách chọn một: mũi tên / Home / End di chuyển, Enter hoặc Space chọn, Esc chỉ đóng menu. */
export function LaunchMenu({ id, label, opts, onClose }: { id: string; label: string; opts: Opt[]; onClose(back: boolean): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    // Island chưa nhận bàn phím: xin trước rồi mới đặt focus vào mục đang chọn.
    void Promise.resolve(window.island.invoke("island:keyboard", true)).catch(() => undefined).then(() => setTimeout(() => (el?.querySelector<HTMLElement>('[aria-selected="true"]') ?? el?.querySelector<HTMLElement>("[role=option]"))?.focus({ preventScroll: true }), 40));
    // Khung island nở thêm theo chiều cao menu: cuộn sau khi đã nở.
    const tm = setTimeout(() => el?.scrollIntoView({ block: "nearest" }), 60);
    return () => clearTimeout(tm);
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (isImeKey(e)) return;
    const els = [...(ref.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])], i = els.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); e.stopPropagation(); els[(n + els.length) % els.length]?.focus(); };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? els.length - 1 : i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(els.length - 1);
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(true); }
    else if (e.key === "Tab") onClose(false);
  };
  return (
    <div ref={ref} id={id} className="lb-menu" role="listbox" aria-label={label} onKeyDown={onKey}>
      {opts.map((o) => (
        <div key={o.id} role="option" aria-selected={o.on} tabIndex={-1} className="lb-opt" onClick={o.pick}
          onKeyDown={(e) => { if (isRealKey(e) || (e.key === " " && !isImeKey(e))) { e.preventDefault(); e.stopPropagation(); o.pick(); } }}>
          <Icon name={o.icon} size={14} />
          <span className="lb-opt-t"><span className={`lb-opt-n${o.sens ? " sens" : ""}`} title={o.label}>{o.label}</span>{o.hint && <small className="lb-opt-h">{o.hint}</small>}</span>
          {o.on && <Icon name="tick" size={14} />}
        </div>
      ))}
    </div>
  );
}

export interface LaunchBarProps {
  setToast(m: string): void;
  now: number;
  /** Đổi khi danh sách phiên đổi (id + trạng thái): lấy lại danh sách thư mục/phiên. */
  sessionsKey: string;
  /** Nút cuối hàng chip (hạn mức). */
  trailing?: ReactNode;
  /** Dữ liệu dựng sẵn cho test. */
  initial?: { targets?: LaunchTargets; models?: ModelInfo[]; menu?: MenuId; choice?: Partial<LaunchChoice> };
}

/** Khởi chạy agent trên một tác vụ trong terminal mới. */
export function LaunchBar({ setToast, now, sessionsKey, trailing, initial }: LaunchBarProps) {
  const t = useT();
  const { lang, te } = useTe();
  const uid = useId();
  const [saved, setSaved] = useState(loadPick);
  const [folder, setFolder] = useState(initial?.choice?.folder ?? "");
  const [session, setSession] = useState(initial?.choice?.session ?? "");
  const [targets, setTargets] = useState<LaunchTargets | null>(initial?.targets ?? null);
  const [models, setModels] = useState<ModelInfo[]>(initial?.models ?? []);
  const [menu, setMenu] = useState<MenuId | null>(initial?.menu ?? null);
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const grab = useKeyboardGrab(input);

  const agent = initial?.choice?.agent ?? saved.agent;
  const choice: LaunchChoice = { agent, folder, session, model: initial?.choice?.model ?? saved.models[agent] };

  const load = useCallback(() => { agentxApi.launchTargets().then((r) => setTargets((old) => sanitizeTargets(r) ?? old), () => undefined); }, []);
  useEffect(load, [load, sessionsKey]);
  useEffect(() => { let on = true; void getModels().then((m) => { if (on && m) setModels(m); }); return () => { on = false; }; }, []);
  // Bấm ra ngoài menu (kể cả vào ô nhập) thì đóng; chip tự lo việc bật/tắt.
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => { if (!(root.current?.contains(e.target as Node | null) && (e.target as Element).closest?.(".lb-menu, .lb-chip"))) setMenu(null); };
    document.addEventListener("pointerdown", h, true);
    return () => document.removeEventListener("pointerdown", h, true);
  }, [menu]);

  const cur = folderOf(targets, choice);
  const sessions = sessionsFor(targets, choice);
  const curSession = sessions.find((s) => s.id === session);
  const list = modelsFor(models, agent);
  const curModel = list.find((m) => m.id === choice.model);

  const chipRef = (id: MenuId) => root.current?.querySelector<HTMLElement>(`[data-chip="${id}"]`);
  const close = (back = true) => { const id = menu; setMenu(null); if (back && id) chipRef(id)?.focus({ preventScroll: true }); };
  const toggle = (id: MenuId) => { if (menu === id) { close(); return; } load(); setMenu(id); };
  const keep = (next: typeof saved) => { setSaved(next); savePick(next.agent, next.models); };

  const pickOther = async () => {
    close();
    // Hộp thoại hệ thống nằm ngoài island: giữ island mở trong lúc chọn.
    setHold("draft", true);
    try {
      const r = (await agentxApi.launchFolder()) as { path?: unknown; targets?: unknown } | null;
      const next = r && sanitizeTargets(r.targets);
      if (r && next && typeof r.path === "string") { setTargets(next); setFolder(r.path); setSession(""); }
    } catch { setToast(launchText(null, te)); } finally { if (!task.trim()) setHold("draft", false); }
  };

  const opts = useMemo((): Opt[] => {
    if (menu === "agent") return (["claude", "codex"] as const).map((a: LaunchAgentId) => ({ id: a, label: AGENT_NAME[a], icon: "agent", on: a === agent, pick: () => { keep({ ...saved, agent: a }); setSession(""); close(); } }));
    if (menu === "folder") {
      const items: Opt[] = (targets ? foldersFor(targets, agent) : []).map((f) => ({ id: f.path, label: f.name, hint: shortPath(f.path), icon: "folder", on: cur?.path === f.path, pick: () => { setFolder(f.path); setSession(""); close(); } }));
      if (targets && !targets.folders.some((f) => f.path.toLowerCase() === targets.home.toLowerCase())) items.push({ id: "~", label: te("lbHome"), hint: shortPath(targets.home), icon: "folder", on: !!cur?.home, pick: () => { setFolder(targets.home); setSession(""); close(); } });
      return [...items, { id: "+", label: te("lbOther"), icon: "plus", on: false, pick: () => void pickOther() }];
    }
    if (menu === "session") return [
      { id: "", label: te("lbNew"), hint: te("lbNewHint"), icon: "plus", on: !curSession, pick: () => { setSession(""); close(); } },
      ...sessions.map((s): Opt => ({ id: s.id, label: s.name, hint: [ageText(now - s.at, lang), te(s.fork ? "lbFork" : "lbResume")].filter(Boolean).join(" · "), icon: s.fork ? "branch" : "history", on: s.id === curSession?.id, sens: true, pick: () => { setSession(s.id); close(); } })),
    ];
    if (menu === "model") return [
      { id: "", label: te("lbDefault"), hint: te(curSession ? "lbDefaultResume" : "lbDefaultHint"), icon: "sparkle", on: !curModel, pick: () => { keep({ ...saved, models: { ...saved.models, [agent]: "" } }); close(); } },
      ...list.map((m): Opt => ({ id: m.id, label: m.label || m.id, icon: "sparkle", on: m.id === curModel?.id, pick: () => { keep({ ...saved, models: { ...saved.models, [agent]: m.id } }); close(); } })),
    ];
    return [];
  }, [menu, agent, saved, targets, models, folder, session, lang, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async () => {
    if (!task.trim() || busy) return;
    setBusy(true);
    try {
      const r = await window.island.invoke<LaunchRes>("agent:launch", agent, task, optionsOf(targets, choice, models));
      setToast(launchText(r, te));
      if (r?.ok) { setTask(""); setSession(""); } else load();
    } catch {
      setToast(launchText(null, te));
    } finally { setBusy(false); }
  };

  const chip = (id: MenuId, what: string, value: string, icon: string, o: { title?: string; sens?: boolean; set?: boolean } = {}) => (
    <button type="button" data-chip={id} className={`lb-chip lb-c-${id}${o.set ? " is-set" : ""}`} aria-haspopup="listbox" aria-expanded={menu === id} aria-controls={menu === id ? `${uid}-m` : undefined}
      aria-label={te("lbPick", { what, value })} title={o.title ?? te("lbPick", { what, value })} onClick={() => toggle(id)}
      onKeyDown={(e) => { if (e.key === "ArrowDown" && menu !== id) { e.preventDefault(); e.stopPropagation(); toggle(id); } else if (e.key === "Escape" && menu) { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <Icon name={icon} size={14} /><span className={`lb-chip-t${o.sens ? " sens" : ""}`}>{value}</span>
    </button>
  );
  const folderName = cur ? (cur.home ? te("lbHome") : cur.name) : "…";
  const WHAT = { agent: "lbAgent", folder: "lbFolder", session: "lbSession", model: "lbModel" } as const;

  return (
    <div ref={root} className={`lb glow-field${busy ? " busy" : ""}`} onClick={(e) => e.stopPropagation()}>
      <div className="lb-main">
        <input ref={input} className="lb-input" value={task} maxLength={4000} aria-label={t("launchLabel")} placeholder={t("launchPlaceholder")} onMouseDown={grab} onChange={(e) => setTask(e.target.value)} onKeyDown={(e) => { if (isRealKey(e)) void go(); }}
          onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node | null)) void window.island.invoke("island:keyboard", false); }} />
        <button type="button" className="send-btn" disabled={!task.trim() || busy} aria-busy={busy} onClick={() => void go()} aria-label={te("lbSend")} title={te("lbSend")}><Icon name="send" size={18} /></button>
      </div>
      <div className="lb-chips">
        {chip("agent", te("lbAgent"), AGENT_NAME[agent], "agent")}
        {chip("folder", te("lbFolder"), folderName, "folder", { title: cur?.path, set: !!folder })}
        {chip("session", te("lbSession"), curSession ? curSession.name : te("lbNew"), curSession ? (curSession.fork ? "branch" : "history") : "plus", { sens: !!curSession, set: !!curSession })}
        {chip("model", te("lbModel"), curModel ? curModel.label || curModel.id : te("lbDefault"), "sparkle", { set: !!curModel })}
        {trailing}
      </div>
      {menu && <LaunchMenu key={menu} id={`${uid}-m`} label={te(WHAT[menu])} opts={opts} onClose={close} />}
    </div>
  );
}
