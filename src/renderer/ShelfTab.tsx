import { useEffect, useState } from "react";
import type { ShelfItem } from "../core/types";
import { useT } from "./i18n";
import "./shelf.css";

interface Share { ok: boolean; message?: string; url?: string; qr?: string; expiresAt?: number }

const isWindows = /Windows/.test(navigator.userAgent);
const human = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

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
    try { const r = await window.island.invoke<{ ok: boolean; message?: string }>("shelf:share-windows", []); if (!r.ok && r.message) setToast(r.message); }
    finally { setSharing(false); }
  };
  const send = async (id: string) => setShare({ id, s: await window.island.invoke<Share>("shelf:share", id) });
  const onDrop = async (e: React.DragEvent) => { e.preventDefault(); setOver(false); const n = await addDropped(e.dataTransfer.files); if (n) setToast(t("shelfAdded")); };
  const mins = share?.s.expiresAt ? Math.max(1, Math.ceil((share.s.expiresAt - now) / 60_000)) : 0;

  return (
    <div className="shelf">
      <div className={`shelf-drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>{t("dropHere")}</div>
      {share?.s.ok && share.s.qr && (
        <div className="shelf-qr">
          <div className="qr" dangerouslySetInnerHTML={{ __html: share.s.qr }} />
          <div><b>{t("scanToDownload")}</b><br /><small>{t("shareNote")} · {mins} {t("minShort")}</small><br /><button className="btn small" onClick={() => setShare(null)}>{t("close")}</button></div>
        </div>
      )}
      {share && !share.s.ok && <div className="banner warn">{share.s.message}</div>}
      <ul className="shelf-list">
        {items.map((i) => (
          <li key={i.id} className={`shelf-row ${i.missing ? "missing" : ""}`} draggable={!i.missing}
            onDragStart={(e) => { e.preventDefault(); if (!i.missing) window.island.shelfDrag(i.id); }}>
            <div className="shelf-name"><b title={i.path}>{i.dir ? "📁 " : ""}{i.name}</b><small>{i.missing ? t("fileMissing") : i.dir ? t("folder") : human(i.size)}</small></div>
            {!i.dir && !i.missing && <button className="btn small" onClick={() => send(i.id)}>{t("sendToPhone")}</button>}
            <button className="btn small" onClick={() => window.island.invoke("shelf:reveal", i.id)} disabled={i.missing}>{t("reveal")}</button>
            <button className="icon-btn" aria-label={t("remove")} title={t("remove")} onClick={() => window.island.invoke("shelf:remove", i.id)}>✕</button>
          </li>
        ))}
      </ul>
      {items.length > 0 && (
        <div className="shelf-actions">
          {isWindows && <button className="btn small" disabled={sharing || !items.some((i) => !i.missing)} title={t("shareWindowsTip")} onClick={shareAll}>{t("shareWindows")}</button>}
          <span className="grow" />
          <button className="link" onClick={() => window.island.invoke("shelf:clear")}>{t("clearShelf")}</button>
        </div>
      )}
    </div>
  );
}
