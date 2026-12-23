import { useEffect, type ReactNode } from "react";
import { Button, Card, Chip, ErrorState, Skeleton } from "../design";
import { Icon } from "../icons";
import { isLinkOnly, type ConnectItem } from "./connectItems";
import type { StepCtx } from "./ctx";
import type { OnbKey } from "./i18n";
import type { ConnectId } from "./model";
import type { NotifAccess } from "./onbApi";
import { ActionButton, CallStatus, InfoBlock, TryButton } from "./parts";
import { useCall } from "./useCall";
import { useConnectSystem, type ConnectSystem, type ItemCall } from "./useConnectSystem";

interface Meta { icon: string; title: OnbKey; desc: OnbKey; reads: OnbKey; stores: OnbKey; note?: OnbKey; page?: string }
/** Nhãn từng mục. Thêm một mục = thêm một dòng ở đây + id trong model.CONNECT_IDS + luật trong connectItems.ts. */
const META: Record<ConnectId, Meta> = {
  autostart: { icon: "timer", title: "aTitle", desc: "aDesc", reads: "aReads", stores: "aStores" },
  claude: { icon: "agent", title: "kTitle", desc: "kDesc", reads: "kReads", stores: "kStores", note: "kRestart" },
  codex: { icon: "agent", title: "xTitle", desc: "xDesc", reads: "xReads", stores: "xStores" },
  notif: { icon: "bell", title: "nTitle", desc: "nDesc", reads: "nReads", stores: "nStores", note: "nNeeds" },
  mic: { icon: "mic", title: "mTitle", desc: "mDesc", reads: "mReads", stores: "mStores", page: "voice" },
  calendar: { icon: "calendar", title: "lTitle", desc: "lDesc", reads: "lReads", stores: "lStores", page: "calendar" },
  inbox: { icon: "inbox", title: "iTitle", desc: "iDesc", reads: "iReads", stores: "iStores", page: "inbox" },
};
const ENABLE_LABEL: Record<ConnectId, OnbKey> = {
  autostart: "cEnable", claude: "kInstall", codex: "xInstall", notif: "cEnable", mic: "mTest", calendar: "lOpen", inbox: "iOpen",
};
const BUSY_LABEL: Record<ConnectId, OnbKey> = {
  autostart: "cAllBusy", claude: "kInstalling", codex: "kInstalling", notif: "cAllBusy", mic: "mTesting", calendar: "cAllBusy", inbox: "cAllBusy",
};

/** Quyền thông báo của Windows (chỉ kiểm khi mục đã bật). */
function AccessCheck({ ctx }: { ctx: StepCtx }) {
  const { t, api } = ctx;
  const check = useCall<[], NotifAccess>(() => api.checkNotifAccess(), { fallback: t("nCheckErr") });
  const { run } = check;
  useEffect(() => { void run(); }, [run]);
  const s = check.state;
  if (s.status === "idle" || s.status === "loading") return <Skeleton rows={1} label={t("nChecking")} />;
  if (s.status === "error") return <ErrorState title={t("nCheckErr")} detail={s.message} retryLabel={t("retry")} onRetry={() => void run()} />;
  const a = s.value;
  return (
    <div className="ob-access" role="status">
      {a.level === "allowed" && <p className="ob-msg ob-msg-ok"><Icon name="tick" size={14} /><span>{t("nAllowed")}</span></p>}
      {a.level === "denied" && (
        <>
          <p className="ob-msg ob-msg-err"><Icon name="warn" size={14} /><span>{t("nDenied")} {t("nDeniedFix")}</span></p>
          <div className="ob-actions"><Button size="sm" onClick={() => void api.openWindowsNotifSettings().catch(() => undefined)}>{t("nOpenWin")}</Button><Button size="sm" variant="ghost" icon="history" onClick={() => void run()}>{t("retry")}</Button></div>
        </>
      )}
      {a.level === "unsupported" && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nUnsupported")}</span></p>}
      {a.level === "unknown" && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nUnknown")}</span></p>}
      {a.blockedApps.length > 0 && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nBlocked", { apps: a.blockedApps.join(", ") })}</span></p>}
    </div>
  );
}

/** Kiểm tra Codex đã nối thông chưa (chỉ khi đã cài hook). */
function CodexTest({ ctx }: { ctx: StepCtx }) {
  const { t, api } = ctx;
  const test = useCall(async () => {
    const r = await api.testCodex();
    if (!r.ok) throw new Error(t("xTestFail", { steps: r.failed.join(", ") || "?" }));
  }, { fallback: t("xTestErr") });
  return (
    <>
      <div className="ob-actions"><ActionButton state={test.state} busyLabel={t("trying")} icon="play" onClick={() => void test.run()}>{t("tryNow")}</ActionButton></div>
      <CallStatus state={test.state} okText={t("xTestOk")} />
    </>
  );
}

function StatusChip({ ctx, item, call }: { ctx: StepCtx; item: ConnectItem; call: ItemCall }) {
  const { t } = ctx;
  if (item.done) return <Chip tone="success" icon="tick">{t("stOn")}</Chip>;
  if (call.status === "loading") return <Chip>{t(BUSY_LABEL[item.id])}</Chip>;
  if (item.later) return <Chip>{t("stLater")}</Chip>;
  return <Chip>{t("stOff")}</Chip>;
}

function ConnectCard({ ctx, sys, item, children }: { ctx: StepCtx; sys: ConnectSystem; item: ConnectItem; children?: ReactNode }) {
  const { t, dispatch, openSettings } = ctx;
  const id = item.id;
  const m = META[id];
  const call = sys.calls[id];
  const link = isLinkOnly(id);
  const loading = call.status === "loading";
  const title = t(m.title);
  const canAct = !link || openSettings !== undefined;
  const label = id === "mic" && item.done ? t("mTest") : t(ENABLE_LABEL[id]);
  // Mục đã bật: nút chính chỉ còn với mục "luôn thao tác lại được" (mic: thử lại; claude/codex: cài lại; lịch/hộp thư: mở trang thêm).
  const showAction = canAct && (!item.done || id === "mic" || id === "claude" || id === "codex" || link);
  const fix = call.status === "error" && call.fixKey ? t("cFix", { fix: t(call.fixKey as OnbKey) }) : "";
  return (
    <Card as="section" className="ob-card" aria-label={title}>
      <header className="ob-card-head">
        <span className="ob-card-icon" aria-hidden="true"><Icon name={m.icon} size={18} /></span>
        <h3 className="ob-h3">{title}</h3>
        <StatusChip ctx={ctx} item={item} call={call} />
      </header>
      <p className="ob-note">{t(m.desc)}</p>
      {children}
      <div className="ob-actions">
        {showAction && (
          <ActionButton state={call.status === "error" ? { status: "error", message: call.message } : call.status === "ok" ? { status: "ok", value: undefined } : { status: call.status }} variant={item.done ? "secondary" : "primary"} busyLabel={t(BUSY_LABEL[id])}
            icon={link ? "gear" : id === "mic" ? "mic" : item.done ? "history" : "download"} onClick={() => void sys.enable(id)}>
            {item.done && (id === "claude" || id === "codex") ? t("kReinstall") : label}
          </ActionButton>
        )}
        {!item.done && !item.later && !loading && <Button variant="ghost" size="sm" onClick={() => dispatch({ type: "setConnect", id, value: "skipped" })}>{t("later")}</Button>}
        {id === "mic" && openSettings && <Button variant="ghost" size="sm" icon="gear" onClick={() => openSettings(m.page ?? "voice")}>{t("mVoiceLink")}</Button>}
      </div>
      {link && canAct && !item.done && <p className="ob-note">{t("cOpenLeaves")}</p>}
      {call.status === "error" && <p className="ob-msg ob-msg-err" role="alert"><Icon name="warn" size={14} /><span>{call.message}{fix && <> {fix}</>}</span></p>}
      {call.status === "ok" && !link && id !== "mic" && <p className="ob-msg ob-msg-ok" role="status"><Icon name="tick" size={14} /><span>{id === "claude" ? t("kInstalled") : id === "codex" ? t("xInstalled") : t("stOn")}</span></p>}
      <details className="ob-details">
        <summary>{t("cDetails")}</summary>
        <InfoBlock ctx={ctx} reads={t(m.reads)} stores={t(m.stores)} note={m.note ? t(m.note) : undefined} />
      </details>
    </Card>
  );
}

/** Thân riêng của từng mục (phần dưới mô tả). */
function extra(ctx: StepCtx, sys: ConnectSystem, item: ConnectItem): ReactNode {
  const { t } = ctx;
  switch (item.id) {
    case "autostart":
      return sys.env.autostart.blocked ? <p className="ob-msg ob-msg-warn" role="status"><Icon name="warn" size={14} /><span>{t("aBlocked")}</span></p> : null;
    case "notif": return item.done ? <><AccessCheck ctx={ctx} /><TryButton ctx={ctx} fn={() => ctx.api.tryNotification()} /></> : null;
    // Gói 12: "Thử ngay" chạy hook Claude Code THẬT (phiên giả tự đóng), nên chỉ hiện khi hook đã cài.
    case "claude": return item.done ? <TryButton ctx={ctx} fn={() => ctx.api.tryClaudeHook()} /> : null;
    case "codex": return item.done ? <CodexTest ctx={ctx} /> : null;
    case "mic": {
      const n = sys.env.mic.devices;
      return (
        <>
          {n !== null && n > 0 && <p className="ob-note">{t("mDevices", { n })}</p>}
          {sys.micResult?.ok && <p className="ob-msg ob-msg-ok" role="status"><Icon name="tick" size={14} /><span>{t("mOk")}</span></p>}
        </>
      );
    }
    case "calendar": return sys.env.calendar.accounts ? <p className="ob-msg ob-msg-ok" role="status"><Icon name="tick" size={14} /><span>{t("lOnN", { n: sys.env.calendar.accounts })}</span></p> : null;
    case "inbox": return sys.env.inbox.sources ? <p className="ob-msg ob-msg-ok" role="status"><Icon name="tick" size={14} /><span>{t("iOnN", { n: sys.env.inbox.sources })}</span></p> : null;
    default: return null;
  }
}

const HIDDEN_KEY = { notWindows: "hNotWindows", noClaude: "hNoClaude", noCodex: "hNoCodex", noNode: "hNoNode", noAutostart: "hNoAutostart", noMic: "hNoMic", noInbox: "hNoInbox" } as const satisfies Record<string, OnbKey>;

/**
 * Bước 3: kết nối nhanh. Mỗi mục là một thẻ có trạng thái đọc thật từ hệ thống, nút bật một chạm và "Để sau" riêng;
 * "Bật tất cả đề xuất" bật tuần tự các mục an toàn. Mục không dùng được trên máy này bị ẩn và được giải thích ngắn ở cuối.
 */
export function StepConnect({ ctx }: { ctx: StepCtx }) {
  return <StepConnectView ctx={ctx} sys={useConnectSystem(ctx)} />;
}

/** Phần vẽ thuần của bước (tách khỏi hook để test dựng trực tiếp bằng trạng thái giả). */
export function StepConnectView({ ctx, sys }: { ctx: StepCtx; sys: ConnectSystem }) {
  const { t } = ctx;
  const targets = sys.plan.items.filter((i) => i.recommended && !i.done && !i.later).map((i) => t(META[i.id].title));

  if (sys.loading) {
    return <div className="ob-stack"><p className="ob-lead">{t("cLead")}</p><Skeleton rows={4} label={t("cChecking")} /></div>;
  }
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("cLead")}</p>
      {sys.error && <ErrorState title={t("cSnapErr")} detail={sys.error} retryLabel={t("retry")} onRetry={() => void sys.refresh()} />}

      <Card as="section" className="ob-card ob-all" aria-label={t("cAll")}>
        <div className="ob-actions">
          <Button variant="primary" icon="tick" loading={sys.bulkBusy} disabled={targets.length === 0} onClick={() => void sys.enableAll()}>{sys.bulkBusy ? t("cAllBusy") : t("cAll")}</Button>
        </div>
        <p className="ob-note" role="status">
          {sys.bulkResult ? t("cAllResult", { ok: sys.bulkResult.ok, n: sys.bulkResult.total }) : targets.length ? t("cAllList", { list: targets.join(", ") }) : t("cAllNone")}
        </p>
      </Card>

      {sys.plan.items.map((item) => <ConnectCard key={item.id} ctx={ctx} sys={sys} item={item}>{extra(ctx, sys, item)}</ConnectCard>)}

      {sys.plan.hidden.length > 0 && (
        <Card as="section" className="ob-card" aria-label={t("hiddenTitle")}>
          <h3 className="ob-h3">{t("hiddenTitle")}</h3>
          <ul className="ob-gestures">
            {sys.plan.hidden.map((h) => <li key={h.id}>{t(HIDDEN_KEY[h.reason], { name: t(META[h.id].title) })}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}
