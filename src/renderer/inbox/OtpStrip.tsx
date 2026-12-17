import { useEffect, useRef, useState } from "react";
import type { InboxOtpView } from "../../core/inbox-ipc";
import { Button } from "../design";
import { inboxOtp } from "./client";
import { useTi, type InboxKey } from "./i18n";
import { otpMinutesLeft } from "./model";
import { useOtp } from "./useOtp";

type T = (k: InboxKey, vars?: Record<string, string | number>) => string;
const FEEDBACK_MS = 2_000;

/** Phần trình bày thuần (không hook dữ liệu) để test dựng HTML tĩnh: mã thật chỉ có khi `masked` = false và `code` khác null. */
export function OtpList({ items, now, t, feedback, onCopy }: {
  items: InboxOtpView[]; now: number; t: T; feedback?: Record<string, "ok" | "fail">; onCopy?(x: InboxOtpView): void;
}) {
  if (!items.length) return null;
  return (
    <section className="inb-otp" role="region" aria-label={t("otpRegion")}>
      <ul className="inb-otp-list" aria-live="polite" aria-relevant="additions text">
        {items.map((x) => {
          const hidden = x.masked || x.code === null;
          const min = otpMinutesLeft(x.expiresAt, now);
          const fb = feedback?.[x.id];
          return (
            <li key={x.id} className="inb-otp-item">
              <div className="inb-otp-main">
                <span className="inb-otp-title">{x.issuer ? t("otpFrom", { n: x.issuer }) : t("otp")}</span>
                {hidden
                  ? <span className="inb-otp-code hidden"><span aria-hidden="true">••••</span><span className="inb-sr">{t("otpMaskedCode")}</span></span>
                  : <span className="inb-otp-code" translate="no">{x.code}</span>}
                <span className="inb-otp-note">{hidden ? t("otpMasked") : min <= 1 ? t("otpExpiresSoon") : t("otpExpires", { m: min })}</span>
              </div>
              <Button size="sm" icon="clip" disabled={hidden} aria-label={x.issuer ? t("otpCopyLabelFrom", { n: x.issuer }) : t("otpCopyLabel")}
                onClick={() => onCopy?.(x)}>
                {fb === "ok" ? t("otpCopied") : fb === "fail" ? t("otpCopyFailed") : t("otpCopy")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Dải "Mã xác thực" đặt trên danh sách hộp thư. Không có mã nào → không vẽ gì và không chạy bộ hẹn giờ. */
export function OtpStrip({ onToast }: { onToast?(m: string): void }) {
  const { t } = useTi();
  const { items, now, reload } = useOtp();
  const [feedback, setFeedback] = useState<Record<string, "ok" | "fail">>({});
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const copy = (x: InboxOtpView) => {
    const done = (r: "ok" | "fail") => {
      setFeedback((f) => ({ ...f, [x.id]: r }));
      if (r === "fail") onToast?.(t("otpCopyFailed"));
      timers.current.push(setTimeout(() => setFeedback((f) => { const n = { ...f }; delete n[x.id]; return n; }), FEEDBACK_MS));
      reload();
    };
    void inboxOtp.copyCode(x.id).then((ok) => done(ok ? "ok" : "fail"), () => done("fail"));
  };
  return <OtpList items={items} now={now} t={t} feedback={feedback} onCopy={copy} />;
}
