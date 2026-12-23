import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationSummary } from "../../core/chat-types";
import { useT, type Lang } from "../i18n";
import { DUR, EASE, EmptyState, ErrorState, Skeleton, useMotionPrefs } from "../design";
import { Icon } from "../icons";
import { fmt } from "./hooks";
import { cleanTitle, groupHistory } from "./history";
import { isImeKey } from "../i18n/ime";

/** Trượt bằng chuỗi `transform` (chạy ở compositor, không khựng khi danh sách/tin nhắn đang render) và không nảy quá đích. */
const SLIDE = { duration: DUR.base / 1000, ease: EASE.out };
/** Ra ngắn hơn vào: ngăn kéo che khung chat nên phải nhường chỗ nhanh. */
const SLIDE_OUT = { duration: 0.16, ease: EASE.in };
const OFF = "translateX(-104%)";

const ago = (ts: number, now: number, lang: Lang, t: ReturnType<typeof useT>) => {
  const m = Math.round((now - ts) / 60000);
  if (m < 1) return t("assistant.agoNow");
  if (m < 60) return fmt(t("assistant.agoMin"), { n: m });
  if (m < 1440) return fmt(t("assistant.agoHour"), { n: Math.round(m / 60) });
  return new Date(ts).toLocaleDateString(lang === "vi" ? "vi-VN" : "en-US", { day: "numeric", month: "short" });
};

/** Ngăn kéo hội thoại: tìm (bỏ dấu), nhóm Hôm nay/Hôm qua/Cũ hơn, đổi tên tại chỗ, xóa (bấm hai lần), xóa tất cả. */
export function Drawer({ list, status, onRetry, currentId, lang, onOpen, onNew, onRename, onDelete, onDeleteAll, onClose, grab }: {
  list: ConversationSummary[]; status: "loading" | "ready" | "error"; onRetry(): void; currentId: string | null; lang: Lang;
  onOpen(id: string): void; onNew(): void; onRename(id: string, title: string): void; onDelete(id: string): void; onDeleteAll(): void; onClose(): void;
  grab(): void;
}) {
  const t = useT();
  const reduce = useMotionPrefs().reduced;
  const [q, setQ] = useState("");
  const [arm, setArm] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; v: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const now = Date.now();
  const groups = useMemo(() => groupHistory(list, q, now), [list, q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const id = setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 240); return () => { clearTimeout(id); clearTimeout(armTimer.current); }; }, []);
  const armFor = (id: string) => { setArm(id); clearTimeout(armTimer.current); armTimer.current = setTimeout(() => setArm(null), 3000); };
  const del = (id: string) => { if (arm !== id) { armFor(id); return; } setArm(null); onDelete(id); };
  const commitRename = () => { if (!edit) return; const v = cleanTitle(edit.v); if (v) onRename(edit.id, v); setEdit(null); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !edit) { e.preventDefault(); e.stopPropagation(); onClose(); }
    if (e.key === "Tab") {
      const f = [...(rootRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input") ?? [])];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 ? 0 : i + 1);
      e.preventDefault(); f[n]!.focus();
    }
  };

  return (
    <motion.div className="aix-drawer-wrap" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.16 }} onClick={onClose}>
      <motion.aside ref={rootRef} className="aix-drawer" role="dialog" aria-modal="true" aria-label={t("assistant.history")} onKeyDown={onKey} onClick={(e) => e.stopPropagation()}
        initial={reduce ? false : { transform: OFF }} animate={{ transform: "translateX(0%)" }} exit={reduce ? { opacity: 0 } : { transform: OFF, transition: SLIDE_OUT }} transition={reduce ? { duration: 0 } : SLIDE}>
        <div className="aix-drawer-head">
          <input ref={searchRef} className="aix-drawer-search" placeholder={t("assistant.search")} value={q} onPointerDown={grab} onChange={(e) => setQ(e.target.value)} aria-label={t("assistant.search")} spellCheck={false} />
          <button type="button" className="ai-ib" onClick={onNew} title={t("assistant.newChat")} aria-label={t("assistant.newChat")}><Icon name="compose" size={15} /></button>
          <button type="button" className="ai-ib" onClick={onClose} title={t("assistant.closeHistory")} aria-label={t("assistant.closeHistory")}><Icon name="x" size={14} /></button>
        </div>
        <div className="aix-drawer-list">
          {status === "loading" && list.length === 0 && <Skeleton rows={4} label={t("assistant.loadingChats")} />}
          {status === "error" && list.length === 0 && <ErrorState title={t("assistant.chatsErr")} detail={t("assistant.chatsErrWhy")} fix={t("assistant.chatsErrFix")} retryLabel={t("assistant.act_retry")} onRetry={onRetry} />}
          {status === "ready" && list.length === 0 && <EmptyState icon="chat" title={t("assistant.noChats")} hint={t("assistant.noChatsHint")} action={{ label: t("assistant.newChat"), onClick: onNew }} />}
          {list.length > 0 && groups.length === 0 && <div className="ai-muted">{t("assistant.noMatch")}</div>}
          {groups.map((g) => (
            <section key={g.id} aria-label={t(`assistant.${g.id}`)}>
              <h4 className="aix-drawer-grp">{t(`assistant.${g.id}`)}</h4>
              {g.items.map((c) => (
                <div key={c.id} className={`aix-conv ${c.id === currentId ? "on" : ""}`}>
                  {edit?.id === c.id ? (
                    <input className="aix-conv-edit" autoFocus value={edit.v} maxLength={80} aria-label={t("assistant.renamePh")} placeholder={t("assistant.renamePh")}
                      onChange={(e) => setEdit({ id: c.id, v: e.target.value })} onBlur={commitRename}
                      onKeyDown={(e) => { if (isImeKey(e)) return; if (e.key === "Enter") { e.preventDefault(); commitRename(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setEdit(null); } }} />
                  ) : (
                    <button type="button" className="aix-conv-main" onClick={() => onOpen(c.id)} aria-current={c.id === currentId ? "true" : undefined}>
                      <span className="aix-conv-t">{c.title}</span>
                      <span className="aix-conv-s">{ago(c.updatedAt, now, lang, t)} · {c.count} {t("assistant.msgs")}</span>
                    </button>
                  )}
                  {edit?.id !== c.id && (
                    <span className="aix-conv-acts">
                      <button type="button" className="ai-ib sm" onClick={() => setEdit({ id: c.id, v: c.title })} title={t("assistant.rename")} aria-label={`${t("assistant.rename")}: ${c.title}`}><Icon name="edit" size={13} /></button>
                      <button type="button" className={`ai-ib sm ${arm === c.id ? "arm" : ""}`} onClick={() => del(c.id)} title={arm === c.id ? t("assistant.delSure") : t("assistant.del")} aria-label={`${arm === c.id ? t("assistant.delSure") : t("assistant.del")}: ${c.title}`}><Icon name="trash" size={13} /></button>
                    </span>
                  )}
                </div>
              ))}
            </section>
          ))}
        </div>
        {list.length > 1 && (
          <button type="button" className={`link ai-clear ${arm === "*" ? "arm" : ""}`} onClick={() => { if (arm !== "*") { armFor("*"); return; } setArm(null); onDeleteAll(); }}>
            {arm === "*" ? t("assistant.clearSure") : t("assistant.clearAll")}
          </button>
        )}
      </motion.aside>
    </motion.div>
  );
}
