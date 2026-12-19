import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Banner, Button, SearchField } from "../design";
import { type NoteApi, type NoteListItem, createNoteApi } from "./api";
import type { Tn } from "./i18n";
import { clock, failText, formatWhen, previewText } from "./model";
import { useNotesLang, useNotesT } from "./use-notes-t";
import { useNoteVoice, type NoteVoiceOutcome } from "./use-note-voice";
import { setVisibleInterval } from "../visible-interval";
import { isRealKey } from "../i18n/ime";

export interface NotesPanelProps {
  /** Tiêm cầu IPC (mặc định window.island.note). */
  api?: NoteApi;
  /** Ép ngôn ngữ; không truyền thì theo giao diện. */
  vi?: boolean;
  /** Chờ trước khi gọi tìm kiếm khi gõ (ms). */
  searchDelayMs?: number;
}

type Status = { tone: "info" | "danger"; text: string } | null;

/** Chấm đỏ "đang ghi âm" (đặt lên island). Có nhãn đọc được, không chỉ dựa vào màu. */
export function RecordingDot({ t, startedAt, now }: { t: Tn; startedAt?: number; now?: number }) {
  const label = startedAt && now ? `${t("recordingDot")} ${clock(now - startedAt)}` : t("recordingDot");
  return <span className="nte-rec-dot" role="img" aria-label={label} title={label} />;
}

/** Một dòng ghi chú: bấm để xem nội dung và các thao tác (mở, hiện trong thư mục, xuất, xóa). */
function NoteRow({ n, api, t, lang, open, onToggle, onStatus, onChanged }: { n: NoteListItem; api: NoteApi; t: Tn; lang: "vi" | "en"; open: boolean; onToggle(): void; onStatus(s: Status): void; onChanged(): void }) {
  const [body, setBody] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || body !== null) return;
    let live = true;
    void api.get(n.id).then((r) => { if (!live) return; if (r.ok) setBody(previewText(r.body)); else setBad(true); });
    return () => { live = false; };
  }, [open, body, api, n.id]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const doExport = (tags: boolean) => run(async () => {
    const r = await api.exportNote(n.id, { tags });
    onStatus(r.ok ? { tone: "info", text: t("exported", { file: r.file }) } : { tone: "danger", text: failText(t, r) });
  });
  const doOpen = (reveal: boolean) => run(async () => {
    const r = await api.open({ id: n.id, reveal });
    if (!r.ok) onStatus({ tone: "danger", text: failText(t, r) });
  });
  const doRemove = (confirmed: boolean) => run(async () => {
    const r = await api.remove(n.id, { confirmed });
    if (r.ok) { setConfirm(false); onStatus({ tone: "info", text: t(r.trashed ? "removed" : "removedForever") }); onChanged(); }
    else if (r.code === "needs-confirm") setConfirm(true);
    else onStatus({ tone: "danger", text: failText(t, r) });
  });

  const meta = [formatWhen(n.createdAt, lang), n.app ? t("appMeta", { app: n.app }) : "", n.tags.length ? t("tagsMeta", { tags: n.tags.map((g) => `#${g}`).join(" ") }) : ""].filter(Boolean).join(" · ");
  const panelId = `nte-body-${n.id}`;
  return (
    <li className={`nte-item${open ? " is-open" : ""}`}>
      <button type="button" className="nte-row" aria-expanded={open} aria-controls={open ? panelId : undefined} aria-label={t("expand", { title: n.title })} onClick={onToggle}>
        <span className="nte-title">{n.title}</span>
        {n.voice && <span className="nte-badge">{t("voiceBadge")}</span>}
        <span className="nte-meta">{meta}</span>
        {n.snippet && <span className="nte-snippet">{n.snippet}</span>}
      </button>
      {open && (
        <div id={panelId} className="nte-detail">
          {bad ? <p className="nte-err" role="alert">{t("previewError")}</p> : <pre className="nte-body" aria-label={t("preview")}>{body ?? t("loading")}</pre>}
          <div className="nte-btns">
            <Button size="sm" disabled={busy} onClick={() => void doOpen(false)}>{t("open")}</Button>
            <Button size="sm" disabled={busy} onClick={() => void doOpen(true)}>{t("reveal")}</Button>
            <Button size="sm" disabled={busy} icon="download" onClick={() => void doExport(true)}>{t("export")}</Button>
            <Button size="sm" disabled={busy} onClick={() => void doExport(false)}>{t("exportNoTags")}</Button>
            <Button size="sm" variant="danger" disabled={busy} icon="trash" onClick={() => void doRemove(false)}>{t("remove")}</Button>
          </div>
          {confirm && (
            <div className="nte-confirm" role="alertdialog" aria-label={t("confirmRemove")}>
              <p>{t("confirmRemove")}</p>
              <div className="nte-btns">
                <Button size="sm" variant="danger" disabled={busy} onClick={() => void doRemove(true)}>{t("confirmYes")}</Button>
                <Button size="sm" onClick={() => setConfirm(false)}>{t("cancel")}</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Bảng ghi chú: ô ghi nhanh + nút ghi âm + tìm kiếm + danh sách (xem, mở, xuất, xóa). Ghi chú là file Markdown cục bộ.
 * Người tích hợp đặt vào tab "Công cụ"/Ghi chú: <NotesPanel />. Nút ghi âm chỉ thu khi bấm; chấm đỏ hiện cả trong bảng này
 * và (qua RecordingDot + useNoteRecording) trên island.
 */
export function NotesPanel({ api: apiProp, vi, searchDelayMs = 200 }: NotesPanelProps) {
  const t = useNotesT(vi);
  const lang = useNotesLang(vi);
  const api = useMemo(() => apiProp ?? createNoteApi(), [apiProp]);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<NoteListItem[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loadFail, setLoadFail] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback((q: string) => {
    const my = ++seq.current;
    void api.list({ query: q, limit: 100 }).then((r) => {
      if (!alive.current || my !== seq.current) return; // bỏ câu trả lời cũ về muộn
      if (r.ok) { setItems(r.notes); setTruncated(r.truncated); setLoadFail(false); } else { setItems((cur) => cur ?? []); setLoadFail(true); }
    });
  }, [api]);

  // Tìm kiếm: trễ ngắn khi gõ; lần đầu tải ngay.
  useEffect(() => {
    const h = setTimeout(() => load(query), query === "" && items === null ? 0 : searchDelayMs);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, load, searchDelayMs]);
  // Ghi chú đổi ở nơi khác (ghi nhanh từ Launcher, ghi âm): làm mới.
  useEffect(() => api.onChanged(() => load(query)), [api, load, query]);

  const voice = useNoteVoice(api, t, (o: NoteVoiceOutcome) => {
    setStatus({ tone: o.kind === "problem" ? "danger" : "info", text: o.message });
    if (o.kind === "saved") load(query);
  });
  // Đồng hồ đếm giờ ghi âm: chỉ chạy trong lúc đang ghi.
  useEffect(() => {
    if (voice.phase !== "rec") return;
    setNow(Date.now());
    return setVisibleInterval(() => setNow(Date.now()), 1000);
  }, [voice.phase]);

  const submit = async () => {
    const v = text.trim();
    if (!v || saving) return;
    setSaving(true);
    const r = await api.save({ text: v });
    if (!alive.current) return;
    setSaving(false);
    if (r.ok) { setText(""); setStatus({ tone: "info", text: t("saved") }); load(query); }
    else setStatus({ tone: "danger", text: failText(t, r) });
  };

  const rec = voice.phase === "rec";
  const working = voice.phase === "work" || voice.phase === "starting";
  return (
    <section className="nte-panel" aria-label={t("title")}>
      <form className="nte-quick" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <textarea className="nte-textarea" aria-label={t("quickLabel")} placeholder={t("quickPlaceholder")} rows={3} value={text} maxLength={20000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (isRealKey(e) && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); } }} />
        <div className="nte-btns">
          <Button type="submit" variant="primary" disabled={!text.trim() || saving} loading={saving}>{t(saving ? "saving" : "save")}</Button>
          {rec
            ? <Button variant="danger" icon="stop" onClick={voice.stop}>{t("voiceStop")}</Button>
            : <>
                <Button icon="mic" disabled={working || saving} loading={working && !voice.meeting} onClick={() => void voice.start()}>{t(voice.phase === "work" ? "transcribing" : "voiceStart")}</Button>
                <Button icon="mic" variant="ghost" disabled={working || saving} onClick={() => void voice.startMeeting()}>{t("meetingStart")}</Button>
              </>}
          {rec && !voice.meeting && <Button size="sm" variant="ghost" onClick={voice.cancel}>{t("voiceCancel")}</Button>}
        </div>
        {rec && (
          <div className="nte-recbar" role="status">
            <RecordingDot t={t} startedAt={voice.startedAt} now={now} />
            <span className="nte-rectext">{t("recording")}</span>
            <span className="nte-clock">{clock(now - voice.startedAt)}</span>
            <div className="nte-meter" role="meter" aria-label={t("level")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(voice.level * 100)}><i style={{ transform: `scaleX(${voice.level})` }} /></div>
          </div>
        )}
      </form>

      <div className="nte-status" aria-live="polite">
        {status && <Banner tone={status.tone === "danger" ? "danger" : "info"} dismiss={{ label: t("dismiss"), onClick: () => setStatus(null) }}>{status.text}</Banner>}
      </div>

      <SearchField value={query} onChange={setQuery} label={t("searchLabel")} clearLabel={t("clearSearch")} placeholder={t("searchPlaceholder")} />

      {items === null ? <p className="nte-muted" role="status">{t("loading")}</p>
        : loadFail ? (
          <div className="nte-err" role="alert">
            <p>{t("loadError")}</p>
            <Button size="sm" onClick={() => load(query)}>{t("retry")}</Button>
          </div>
        ) : items.length === 0 ? <p className="nte-muted" role="status">{t(query.trim() ? "noResults" : "empty")}</p>
        : (
          <ul className="nte-list" aria-label={t("listLabel")}>
            {items.map((n) => (
              <NoteRow key={n.id} n={n} api={api} t={t} lang={lang} open={openId === n.id} onToggle={() => setOpenId(openId === n.id ? null : n.id)} onStatus={setStatus} onChanged={() => { setOpenId(null); load(query); }} />
            ))}
          </ul>
        )}
      {truncated && items && items.length > 0 && <p className="nte-muted">{t("truncated")}</p>}

      <div className="nte-btns">
        <Button size="sm" variant="ghost" onClick={() => void api.open({ dir: true }).then((r) => { if (!r.ok) setStatus({ tone: "danger", text: failText(t, r) }); })}>{t("openFolder")}</Button>
      </div>
    </section>
  );
}
