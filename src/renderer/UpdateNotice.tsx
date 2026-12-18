import { Button } from "./design";
import type { Key } from "./i18n";

/**
 * Thẻ trạng thái cập nhật (Agent G). Dùng trong Cài đặt › Cập nhật; người tích hợp có thể gắn vào island
 * (biến thể compact). Mọi hành động đều do người dùng bấm: không có nút nào tự chạy.
 */

export type ActionId = "check" | "download" | "retry" | "install" | "later" | "openRelease";
export interface NoticeModel {
  tone: "neutral" | "info" | "progress" | "ok" | "error";
  title: Key;
  body?: Key;
  version?: string;
  progress?: number;
  busy?: boolean;
  actions: Array<{ id: ActionId; primary?: boolean }>;
}

const ERR: Record<string, Key> = {
  network: "updates.errNetwork",
  "bad-feed": "updates.errNetwork",
  "bad-manifest": "updates.errManifest",
  "bad-signature": "updates.errSignature",
  "bad-key": "updates.errKey",
  "hash-mismatch": "updates.errHash",
  "size-mismatch": "updates.errSize",
  "replay": "updates.errReplay",
  "expired": "updates.errExpired",
  "bad-validity": "updates.errValidity",
  "clock-skew": "updates.errClock",
  "scheme-downgrade": "updates.errScheme",
  "unsupported-scheme": "updates.errSchemeNew",
  "rollback-unavailable": "updates.errRollback",
  cancelled: "updates.errOther",
  portable: "updates.errPortable",
  "open-failed": "updates.errOpen",
};

export function noticeModel(s: UpdateStatusView): NoticeModel {
  switch (s.state) {
    case "idle": return { tone: "neutral", title: "updates.idle", actions: [{ id: "check", primary: true }] };
    case "checking": return { tone: "progress", title: "updates.checking", busy: true, actions: [] };
    case "up-to-date": {
      const title: Key = s.refused === "downgrade" ? "updates.refusedDowngrade" : s.refused === "prerelease" ? "updates.refusedPrerelease" : "updates.upToDate";
      return { tone: "ok", title, actions: [{ id: "check" }] };
    }
    case "no-release": return { tone: "neutral", title: "updates.noRelease", body: "updates.noReleaseBody", actions: [{ id: "check" }] };
    case "available":
      // Bản portable: không có "Tải về" (sẽ kéo bộ cài NSIS); chỉ nút mở trang Release, hiện khi dùng được.
      if (s.portable) return { tone: "info", title: "updates.available", body: "updates.portableBody", version: s.version, actions: [{ id: "openRelease", primary: true }, { id: "later" }] };
      return { tone: "info", title: "updates.available", version: s.version, actions: [{ id: "download", primary: true }, { id: "later" }] };
    case "downloading": return { tone: "progress", title: "updates.downloading", version: s.version, busy: true, progress: s.total > 0 ? Math.min(1, s.received / s.total) : 0, actions: [] };
    case "ready": return { tone: "ok", title: "updates.ready", version: s.version, actions: [{ id: "install", primary: true }, { id: "later" }] };
    case "installing": return { tone: "progress", title: "updates.installing", version: s.version, busy: true, actions: [] };
    case "error": return {
      tone: "error", title: "updates.error", body: ERR[s.code] ?? "updates.errOther",
      actions: s.canRetryDownload ? [{ id: "retry", primary: true }, { id: "check" }] : [{ id: "check", primary: true }],
    };
  }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const LABEL: Record<ActionId, Key> = { check: "updates.check", download: "updates.download", retry: "updates.retry", install: "updates.install", later: "updates.later", openRelease: "updates.openRelease" };

export interface UpdateNoticeProps {
  status: UpdateStatusView;
  t(k: Key): string;
  lang: "vi" | "en";
  onAction(id: ActionId): void;
  compact?: boolean;
}

export function UpdateNotice({ status, t, lang, onAction, compact }: UpdateNoticeProps) {
  const m = noticeModel(status);
  const pct = m.progress !== undefined ? Math.round(m.progress * 100) : undefined;
  const sig = status.state === "available" || status.state === "ready" ? status.signature : undefined;
  return (
    <div className={`upd-card upd-${m.tone}${compact ? " upd-compact" : ""}`} role="status" aria-live="polite" aria-busy={m.busy || undefined}>
      <div className="upd-head">
        <span className="upd-dot" aria-hidden="true" />
        <div className="upd-tx">
          <div className="upd-title">{t(m.title)}{m.version && <b className="upd-ver">{m.version}</b>}</div>
          {m.body && <div className="upd-sub">{t(m.body)}</div>}
          {!compact && status.state === "available" && !status.portable && (
            <div className="upd-sub">{t("updates.size")}: {formatBytes(status.size)}{status.releasedAt ? ` · ${new Date(status.releasedAt).toLocaleDateString(lang)}` : ""}</div>
          )}
          {!compact && sig && <div className={`upd-sub upd-sig ${sig === "valid" ? "ok" : ""}`}>{t(sig === "valid" ? "updates.sigValid" : "updates.sigNone")}</div>}
          {!compact && (status.state === "available" || status.state === "ready") && status.warnings?.includes("legacy-scheme") && <div className="upd-sub upd-sig">{t("updates.sigLegacy")}</div>}
          {!compact && (status.state === "up-to-date" || status.state === "no-release") && (
            <div className="upd-sub">{t("updates.checkedAt")} {new Date(status.checkedAt).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}</div>
          )}
        </div>
      </div>
      {pct !== undefined && (
        <div className="upd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t("updates.downloading")}>
          <i style={{ transform: `scaleX(${m.progress})` }} />
        </div>
      )}
      {pct !== undefined && status.state === "downloading" && <div className="upd-sub upd-num">{status.total > 0 ? `${formatBytes(status.received)} / ${formatBytes(status.total)} · ${pct}%` : formatBytes(status.received)}</div>}
      {!compact && status.state === "available" && status.notes && (
        <details className="upd-notes"><summary>{t("updates.notes")}</summary><pre>{status.notes}</pre></details>
      )}
      {m.actions.length > 0 && (
        <div className="upd-actions">
          {m.actions.map((a) => <Button key={a.id} variant={a.primary ? "primary" : "secondary"} size="sm" onClick={() => onAction(a.id)}>{t(LABEL[a.id])}</Button>)}
        </div>
      )}
    </div>
  );
}
