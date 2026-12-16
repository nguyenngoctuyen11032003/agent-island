import { useEffect, useState } from "react";

interface Started { ok: boolean; message?: string; url?: string; qr?: string; expiresAt?: number }

/** Mục Cài đặt: liên kết điện thoại (QR) để Allow / Deny các yêu cầu quyền cùng Wi-Fi. */
export function PhoneSection({ vi, enabled }: { vi: boolean; enabled: boolean }) {
  const [link, setLink] = useState<Started | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.island.invoke<{ active: boolean }>("phone:status").then((s) => { if (!s.active) setLink(null); }); }, []);
  const start = async () => {
    setBusy(true);
    try { setLink(await window.island.invoke<Started>("phone:start")); }
    catch (e) { setLink({ ok: false, message: String((e as Error)?.message ?? e) }); }
    finally { setBusy(false); }
  };
  const stop = async () => { await window.island.invoke("phone:stop"); setLink(null); };
  const hours = link?.expiresAt ? Math.max(1, Math.round((link.expiresAt - Date.now()) / 3_600_000)) : 0;
  return (
    <section>
      <h2>{vi ? "Trả lời từ điện thoại" : "Answer from your phone"}</h2>
      <p>{vi ? "Quét QR bằng điện thoại cùng Wi-Fi để Cho phép / Từ chối yêu cầu quyền. Lệnh nguy hiểm, câu hỏi và kế hoạch luôn phải trả lời trên máy tính." : "Scan the QR with a phone on the same Wi-Fi to Allow / Deny permission requests. Dangerous commands, questions and plans are always answered on the PC."}</p>
      {link?.ok && link.qr ? (
        <>
          <div style={{ width: 180, background: "#fff", borderRadius: 12, padding: 6 }} dangerouslySetInnerHTML={{ __html: link.qr }} />
          <small>{vi ? `Liên kết có hiệu lực khoảng ${hours} giờ, chỉ trong mạng nội bộ, kèm mã ngẫu nhiên. Trang phải mở sẵn (không phải thông báo đẩy).` : `Link valid about ${hours} h, local network only, random token. The page must stay open (not a push notification).`}</small>
          <div className="row"><button onClick={stop}>{vi ? "Hủy liên kết" : "Unlink the phone"}</button></div>
        </>
      ) : (
        <div className="row"><button disabled={!enabled || busy} onClick={start}>{vi ? "Tạo liên kết điện thoại" : "Link a phone"}</button></div>
      )}
      {!enabled && <small>{vi ? "Cần bật “Allow / Deny trên island” ở trên." : "Turn on “Allow / Deny from the island” above."}</small>}
      {link && !link.ok && <small className="err">{link.message}</small>}
    </section>
  );
}
