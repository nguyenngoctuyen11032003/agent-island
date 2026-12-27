import { useEffect, useMemo, useRef, useState } from "react";
import type { ShelfMode } from "../core/m8-types";
import { formatBytes, minutesLeft, type ShelfView } from "../core/shelf-core";
import type { ShelfItem } from "../core/types";
import { Button, IconButton, Segmented, useListMotion } from "./design";
import { useT } from "./i18n";
import { ConfirmButton } from "./settings-ui";
import { Icon, snapSize, strokeFor } from "./icons";
import { createShelfApi, type AddOutcome, type ShareReply } from "./shelf/api";
import { leftText, noteText, skipText, useSh, type ShT } from "./shelf/i18n";
import { pasteToShelf } from "./shelf/paste";
import { useShelf, useShelfSettings } from "./shelf/useShelf";
import "./shelf.css";
import { setVisibleInterval } from "./visible-interval";

type Share = ShareReply;

const isWindows = /Windows/.test(navigator.userAgent);
const api = createShelfApi();

/** Tách tên tệp thành thân + đuôi để khi cắt chữ vẫn thấy đuôi (.pdf, .fig…). */
export function splitName(name: string, dir: boolean): [string, string] {
  const i = name.lastIndexOf(".");
  return dir || i <= 0 || name.length - i > 8 ? [name, ""] : [name.slice(0, i), name.slice(i)];
}

function FolderIcon({ size = 14 }: { size?: number }) {
  const px = snapSize(size);
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(px)} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
    </svg>
  );
}

/** Thêm các tệp được thả vào cửa sổ vào kệ (chế độ bỏ trống = mặc định trong cài đặt). Trả về số mục thêm. */
export async function addDropped(files: FileList | File[], mode?: ShelfMode): Promise<number> {
  return (await addFiles(files, mode)).added;
}

async function addFiles(files: FileList | File[], mode?: ShelfMode): Promise<AddOutcome> {
  const paths = [...files].map((f) => window.island.pathForFile(f)).filter(Boolean);
  return paths.length ? api.add(paths, mode) : { added: 0, fellBack: [], skipped: [], rejected: 0 };
}

/** Câu báo sau khi thêm: số mục, và lý do nếu có mục buộc giữ đường dẫn hoặc bị bỏ qua. */
export function addMessage(t: ShT, r: AddOutcome): string {
  if (r.added === 0) return t("addedNone", { why: r.skipped[0] ? skipText(t, r.skipped[0].reason) : skipText(t, "invalid") });
  const base = t("addedN", { n: r.added });
  return r.fellBack.length ? `${base}. ${t("fellBack", { n: r.fellBack.length, why: noteText(t, r.fellBack[0]!.note) })}` : base;
}

function ModeSwitch({ e, now, t, onSwitch }: { e: ShelfView; now: number; t: ShT; onSwitch(e: ShelfView): void }) {
  const copy = e.mode === "copy";
  const left = copy ? minutesLeft(e.expiresAt, now) : null;
  const label = t("modeBtn", { mode: copy ? t("badgeCopy") : t("badgePath"), name: e.name, action: copy ? t("toPath") : t("toCopy") });
  return (
    <button type="button" className={`shf-mode${copy ? " is-copy" : ""}`} aria-label={label} title={label} disabled={(e.dir && !copy) || (copy && e.source === e.path)} onClick={() => onSwitch(e)}>
      {copy ? t("badgeCopy") : t("badgePath")}{left !== null && <span className="shf-left"> · {leftText(t, left)}</span>}
    </button>
  );
}

/** Kệ tạm: thả hoặc dán vào (hoặc "Thêm tệp…"), giữ đường dẫn hoặc sao chép, kéo ra lại, gửi sang điện thoại bằng QR (liên kết 10 phút trong mạng nội bộ). */
export function ShelfTab({ items, setToast, settings }: { items: ShelfItem[]; setToast(m: string): void; /** settings.features.shelf (tùy chọn; thiếu thì tab tự nghe state). */ settings?: unknown }) {
  const t = useT();
  const { t: sh } = useSh();
  const cfg = useShelfSettings(settings);
  const { entries, stats, error, reload } = useShelf(items, api);
  const listRef = useRef<HTMLUListElement>(null);
  useListMotion(listRef, entries.map((e) => e.id).join());
  const [over, setOver] = useState(false);
  const [mode, setMode] = useState<ShelfMode>(cfg.mode);
  const touched = useRef(false);
  useEffect(() => { if (!touched.current) setMode(cfg.mode); }, [cfg.mode]);
  const [share, setShare] = useState<{ id: string; s: Share } | null>(null);
  const [now, setNow] = useState(Date.now());
  // Một nhịp 15 giây khi có liên kết đang hiện hoặc có bản sao đang đếm ngược; không có thì không timer.
  const ticking = share !== null || entries.some((e) => e.mode === "copy" && e.expiresAt > 0);
  useEffect(() => { if (!ticking) return; return setVisibleInterval(() => setNow(Date.now()), 15_000); }, [ticking]);
  useEffect(() => { if (share && !entries.some((i) => i.id === share.id)) setShare(null); }, [entries, share]);
  useEffect(() => { if (share?.s.expiresAt && now > share.s.expiresAt) setShare(null); }, [now, share]);

  const [sharing, setSharing] = useState(false);
  // Bảng Share của Windows: mọi mục còn tồn tại (tệp và thư mục).
  const shareAll = async () => {
    setSharing(true);
    setToast(t("shareOpening"));
    try { const r = await window.island.invoke<{ ok: boolean; message?: string } | undefined>("shelf:share-windows", []); if (r && !r.ok && r.message) setToast(r.message); }
    catch { /* main không trả lời: nút bật lại để thử lần nữa */ }
    finally { setSharing(false); }
  };
  const [sending, setSending] = useState<string | null>(null);
  const send = async (id: string) => {
    if (sending) return;
    setSending(id);
    // Lỗi IPC / trả lời thiếu cũng hiện thành dòng báo lỗi thay vì im lặng.
    try { setShare({ id, s: await api.share(id) }); }
    catch { setShare({ id, s: { ok: false } }); }
    finally { setSending(null); }
  };
  const act = (fn: () => Promise<void>) => { void fn().catch(() => {}); };
  const add = async (files: FileList | File[]) => {
    try { const r = await addFiles(files, mode); if (r.added || r.skipped.length) setToast(addMessage(sh, r)); }
    catch { setToast(sh("openFail")); }
  };
  // Dán (Ctrl+V sau khi bấm vào vùng thả, hoặc nút "Dán" nhờ main chạy lệnh Dán): cả hai đều tới đây qua sự kiện `paste`.
  const onPaste = useRef<(e: ClipboardEvent) => void>(() => {});
  onPaste.current = (e) => {
    if (e.defaultPrevented || (e.target as Element | null)?.closest?.("input, textarea, [contenteditable]")) return;
    const data = e.clipboardData;
    if (!data) return;
    e.preventDefault();
    // Dữ liệu dán chỉ đọc được ngay trong sự kiện: lấy hết trước khi chờ bất cứ gì.
    const content = { files: [...data.files], text: data.getData("text/plain") };
    void pasteToShelf(api, content, (f) => window.island.pathForFile(f), mode)
      .then((r) => { if (!r) setToast(sh("pasteEmpty")); else if (r.added || r.skipped.length) setToast(addMessage(sh, r)); })
      .catch(() => setToast(sh("openFail")));
  };
  useEffect(() => {
    const on = (e: ClipboardEvent) => onPaste.current(e);
    document.addEventListener("paste", on);
    return () => document.removeEventListener("paste", on);
  }, []);
  // Island bình thường không nhận bàn phím: bấm vào vùng thả thì xin lấy, để Ctrl+V tới được đây.
  const grabKeyboard = () => { void window.island.invoke("island:keyboard", true)?.catch(() => {}); };
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); };
  // Cả tab là vùng thả (con trỏ đã báo "thả được" trên toàn island).
  const onDragOver = (e: React.DragEvent) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setOver(true); };
  const onDragLeave = (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); };
  const picker = useRef<HTMLInputElement>(null);
  const onSwitch = async (e: ShelfView) => {
    const r = await api.setMode(e.id, e.mode === "copy" ? "path" : "copy");
    if (!r.ok) setToast(sh("switchFailed", { why: r.reason === "source-missing" ? sh("sourceGone") : noteText(sh, r.reason) }));
  };
  const mins = share?.s.expiresAt ? Math.max(1, Math.ceil((share.s.expiresAt - now) / 60_000)) : 0;
  const summary = useMemo(() => (cfg.showSize ? (stats.copiedBytes > 0 ? sh("totalCopied", { n: stats.count, size: formatBytes(stats.totalBytes), copied: formatBytes(stats.copiedBytes) }) : sh("total", { n: stats.count, size: formatBytes(stats.totalBytes) })) : sh("sizeHidden", { n: stats.count })), [cfg.showSize, stats, sh]);

  return (
    <div className="shelf" onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="shf-toolbar">
        <Segmented<ShelfMode> label={sh("addMode")} size="sm" value={mode} onChange={(v) => { touched.current = true; setMode(v); }}
          options={[{ value: "path", label: sh("modePath") }, { value: "copy", label: sh("modeCopy") }]} />
        <span className="shf-adds">
          <Button size="sm" variant="secondary" icon="plus" title={sh("addFilesTip")} onClick={() => picker.current?.click()}>{sh("addFiles")}</Button>
          <Button size="sm" variant="secondary" icon="clip" title={sh("pasteTip")} onClick={() => act(() => api.pasteNow())}>{sh("paste")}</Button>
        </span>
        <input ref={picker} className="shf-file" type="file" multiple tabIndex={-1} aria-hidden="true" aria-label={sh("addFiles")} onChange={(e) => { const f = e.currentTarget.files; if (f && f.length) void add([...f]); e.currentTarget.value = ""; }} />
      </div>
      <p className="shf-hint">{mode === "copy" ? sh("modeCopyDesc") : sh("modePathDesc")}</p>
      <div className={`shelf-drop ${over ? "over" : ""}`} tabIndex={0} role="group" aria-label={`${t("dropHere")}, ${sh("pasteHint")}`} onPointerDown={grabKeyboard}>{t("dropHere")}<small>{sh("pasteHint")}</small></div>
      {error && (
        <div className="shelf-err" role="alert"><Icon name="warn" size={14} /><span>{sh("listError")}</span><Button size="sm" onClick={reload}>{sh("retry")}</Button></div>
      )}
      {share?.s.ok && share.s.qr && (
        <div className="shelf-qr">
          <div className="qr" dangerouslySetInnerHTML={{ __html: share.s.qr }} />
          <div className="shelf-qr-tx"><b>{t("scanToDownload")}</b><small>{t("shareNote")} · {mins} {t("minShort")}</small><Button size="sm" onClick={() => setShare(null)}>{t("close")}</Button></div>
        </div>
      )}
      {share && !share.s.ok && (
        <div className="shelf-err" role="alert">
          <Icon name="warn" size={14} />
          <span>{share.s.message || `${t("sendToPhone")}: ${t("featureError").toLowerCase()}`}</span>
          <IconButton icon="x" size={14} label={t("close")} onClick={() => setShare(null)} />
        </div>
      )}
      <ul className="shelf-list" ref={listRef}>
        {entries.map((i) => { const [stem, ext] = splitName(i.name, i.dir); return (
          <li key={i.id} data-lm={i.id} className={`shelf-row ${i.missing ? "missing" : ""}`} draggable={!i.missing} title={i.missing ? undefined : i.mode === "path" ? `${sh("dragTip")}. ${sh("dragCtrl")}` : sh("dragTip")}
            onDragStart={(e) => { e.preventDefault(); if (!i.missing) window.island.shelfDrag(i.id); }}>
            <div className="shelf-name">
              <b title={i.source}>{i.dir && <FolderIcon />}<span className="shelf-stem sens">{stem}</span>{ext && <span className="shelf-ext">{ext}</span>}</b>
              <small className="shf-meta">
                {i.missing ? t("fileMissing") : i.dir ? t("folder") : cfg.showSize ? formatBytes(i.size) : null}
                {!i.missing && (i.dir || cfg.showSize) && " · "}
                {!i.missing && <ModeSwitch e={i} now={now} t={sh} onSwitch={(e) => void onSwitch(e)} />}
              </small>
              {i.note && !i.missing && <small className="shf-note">{noteText(sh, i.note)}</small>}
            </div>
            {!i.dir && !i.missing && <Button size="sm" variant="secondary" disabled={sending !== null && sending !== i.id} loading={sending === i.id} onClick={() => void send(i.id)}>{t("sendToPhone")}</Button>}
            {!i.missing && <Button size="sm" variant="ghost" onClick={() => act(() => api.reveal(i.id))}>{t("reveal")}</Button>}
            <IconButton icon="x" size={14} label={`${t("remove")}: ${i.name}`} onClick={() => act(() => api.remove(i.id))} />
          </li>
        ); })}
      </ul>
      {entries.length > 0 && (
        <div className="shelf-actions">
          <span className="shf-total" role="status">{summary}</span>
          <span className="grow" />
          {isWindows && <Button size="sm" variant="ghost" loading={sharing} disabled={!entries.some((i) => !i.missing)} title={t("shareWindowsTip")} onClick={shareAll}>{t("shareWindows")}</Button>}
          <ConfirmButton className="link shf-wipe" label={t("clearShelf")} confirm={sh("clearConfirm")} onConfirm={() => act(() => api.clear())} />
        </div>
      )}
    </div>
  );
}
