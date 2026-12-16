import { useEffect, useState } from "react";
import type { ShelfItem } from "../core/types";
import { useT } from "./i18n";
import { Icon, snapSize, strokeFor } from "./icons";
import "./shelf.css";

interface Share { ok: boolean; message?: string; url?: string; qr?: string; expiresAt?: number }

const isWindows = /Windows/.test(navigator.userAgent);
const human = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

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

/** Thêm các tệp được thả vào cửa sổ vào kệ. Trả về số mục thêm. */
export async function addDropped(files: FileList | File[]): Promise<number> {
  const paths = [...files].map((f) => window.island.pathForFile(f)).filter(Boolean);
  return paths.length ? window.island.invoke<number>("shelf:add", paths) : 0;
}

/** Kệ tạm: thả tệp vào, kéo ra lại, hoặc gửi sang điện thoại bằng QR (liên kết 10 phút trong mạng nội bộ). */
export function ShelfTab({ items, setToast }: { items: ShelfItem[]; setToast(m: string): void }) {
  const t = useT();
  const [over, setOver] = useState(false);
  const [share, setShare] = useState<{ id: string; s: Share } | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!share) return; const i = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(i); }, [share]);
  useEffect(() => { if (share && !items.some((i) => i.id === share.id)) setShare(null); }, [items, share]);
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
    try { setShare({ id, s: (await window.island.invoke<Share | undefined>("shelf:share", id)) ?? { ok: false } }); }
    catch { setShare({ id, s: { ok: false } }); }
    finally { setSending(null); }
  };
  const act = (channel: string, id?: string) => { void window.island.invoke(channel, ...(id ? [id] : [])).catch(() => {}); };
  const onDrop = async (e: React.DragEvent) => { e.preventDefault(); setOver(false); const n = await addDropped(e.dataTransfer.files); if (n) setToast(t("shelfAdded")); };
  const mins = share?.s.expiresAt ? Math.max(1, Math.ceil((share.s.expiresAt - now) / 60_000)) : 0;

  return (
    <div className="shelf">
      <div className={`shelf-drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>{t("dropHere")}</div>
      {share?.s.ok && share.s.qr && (
        <div className="shelf-qr">
          <div className="qr" dangerouslySetInnerHTML={{ __html: share.s.qr }} />
          <div className="shelf-qr-tx"><b>{t("scanToDownload")}</b><small>{t("shareNote")} · {mins} {t("minShort")}</small><button className="btn small" onClick={() => setShare(null)}>{t("close")}</button></div>
        </div>
      )}
      {share && !share.s.ok && (
        <div className="shelf-err" role="alert">
          <Icon name="warn" size={13} />
          <span>{share.s.message || `${t("sendToPhone")}: ${t("featureError").toLowerCase()}`}</span>
          <button className="icon-btn round" aria-label={t("close")} title={t("close")} onClick={() => setShare(null)}><Icon name="x" size={12} /></button>
        </div>
      )}
      <ul className="shelf-list">
        {items.map((i) => { const [stem, ext] = splitName(i.name, i.dir); return (
          <li key={i.id} className={`shelf-row ${i.missing ? "missing" : ""}`} draggable={!i.missing}
            onDragStart={(e) => { e.preventDefault(); if (!i.missing) window.island.shelfDrag(i.id); }}>
            <div className="shelf-name">
              <b title={i.path}>{i.dir && <FolderIcon />}<span className="shelf-stem">{stem}</span>{ext && <span className="shelf-ext">{ext}</span>}</b>
              <small>{i.missing ? t("fileMissing") : i.dir ? t("folder") : human(i.size)}</small>
            </div>
            {!i.dir && !i.missing && <button className="btn small" disabled={sending !== null} aria-busy={sending === i.id || undefined} onClick={() => void send(i.id)}>{t("sendToPhone")}</button>}
            {!i.missing && <button className="btn small" onClick={() => act("shelf:reveal", i.id)}>{t("reveal")}</button>}
            <button className="icon-btn round" aria-label={`${t("remove")}: ${i.name}`} title={t("remove")} onClick={() => act("shelf:remove", i.id)}><Icon name="x" size={12} /></button>
          </li>
        ); })}
      </ul>
      {items.length > 0 && (
        <div className="shelf-actions">
          {isWindows && <button className="btn small" disabled={sharing || !items.some((i) => !i.missing)} title={t("shareWindowsTip")} onClick={shareAll}>{t("shareWindows")}</button>}
          <span className="grow" />
          <button className="link" onClick={() => act("shelf:clear")}>{t("clearShelf")}</button>
        </div>
      )}
    </div>
  );
}
