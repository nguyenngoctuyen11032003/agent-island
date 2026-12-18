// Khối "Hạn mức" của tab Agent: Claude và Codex cùng một kiểu (thanh % + giờ đặt lại + "đầy sau…" + token đã dùng hôm nay/5 giờ/7 ngày).
// Không có số thì nói rõ vì sao kèm hướng dẫn một dòng (không im lặng). Nguồn: snapshot.usage (status line Claude) + IPC quota:get.
import { useCallback, useEffect, useState } from "react";
import type { UsageInfo } from "../../core/usage";
import { api, onEvent } from "../ipc-ns";
import { setVisibleInterval } from "../visible-interval";
import { clock } from "./format";
import { buildCards, type BarView, type CardAction, type CardView } from "./quota-model";
import { useTq, type Tq } from "./quota-i18n";

const POLL_MS = 60_000;

/** Số liệu ước tính + trạng thái status line, lấy qua IPC (main lưu đệm và đọc nền, tăng dần). Không có kênh → null. */
function useQuota(): [QuotaViewData | null, () => void] {
  const [v, setV] = useState<QuotaViewData | null>(null);
  const load = useCallback(() => { api("quota").get().then((r) => setV(r && typeof r === "object" ? r : null), () => setV(null)); }, []);
  useEffect(() => {
    load();
    const stop = setVisibleInterval(load, POLL_MS);
    let off = () => {};
    try { off = onEvent("quota", "changed", load); } catch { /* kênh chưa có */ }
    return () => { stop(); off(); };
  }, [load]);
  return [v, load];
}

function Bar({ b }: { b: BarView }) {
  return (
    <div className={`qa-row ${b.tone}`}>
      <span className="qa-win">{b.label}</span>
      <div className="qa-bar" role="meter" aria-label={b.aria} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, b.pct)} aria-valuetext={b.valueText}>
        <i className="qa-fill" style={{ width: `${b.width}%` }} />
      </div>
      <b className="qa-pct">{b.pct}%</b>
      <span className="qa-meta">
        {b.flag && <em className="qa-flag">{b.flag}</em>}
        {[b.rel, b.abs && `(${b.abs})`].filter(Boolean).join(" ")}
        {b.fullIn && <span className="qa-pace">{b.fullIn}</span>}
      </span>
    </div>
  );
}

function Tokens({ c, tq }: { c: CardView; tq: Tq }) {
  if (!c.tokens) return null;
  const t = c.tokens;
  return (
    <div className="qa-tok" title={tq(c.tokensSource)}>
      <span className="qa-tok-l">{tq("tokLabel")}</span>
      <span><small>{tq("tokToday")}</small> <b>{t.today}</b></span>
      <span><small>{tq("tok5h")}</small> <b>{t.h5}</b></span>
      <span><small>{tq("tok7d")}</small> <b>{t.d7}</b></span>
    </div>
  );
}

const ACTION_LABEL = { enable: "actEnable", chain: "actChain", disable: "actDisable" } as const;
const CONFIRM_TEXT = { enable: "confirmNone", chain: "confirmForeign", disable: "confirmDisable" } as const;

function Card({ c, tq, lang, onAction, busy, notice }: { c: CardView; tq: Tq; lang: "vi" | "en"; onAction(a: CardAction): void; busy: boolean; notice: string }) {
  const [ask, setAsk] = useState<CardAction | null>(null);
  const showEstimate = c.agent === "claude" && c.mode === "estimate";
  const tip = [c.source ? tq(c.source) : "", c.updated !== undefined ? tq("updated", { time: clock(c.updated, lang) }) : ""].filter(Boolean).join(" · ");
  return (
    <div className={`qa-card ${c.stale ? "stale" : ""}`} data-agent={c.agent}>
      <div className="qa-head">
        <h4 className="qa-name">{c.name}</h4>
        {showEstimate && <span className="qa-badge" title={tq("tokClaudeSrc")}>{tq("badgeEstimate")}</span>}
        {c.mode === "exact" && c.updated !== undefined && <span className="qa-upd" title={tip}>{tq("updated", { time: clock(c.updated, lang) })}{c.stale ? ` · ${tq("badgeStale")}` : ""}</span>}
        {c.action && !ask && (
          <button type="button" className="qa-btn" disabled={busy} onClick={() => setAsk(c.action!)}>{tq(ACTION_LABEL[c.action])}</button>
        )}
      </div>
      {c.bars.map((b) => <Bar key={b.key} b={b} />)}
      {c.bars.length === 0 && c.mode !== "off" && c.tokens?.empty !== false && <p className="qa-empty" role="status">{tq("noData")}</p>}
      <Tokens c={c} tq={tq} />
      {c.hints.slice(0, 1).map((h) => <p key={h.k} className="qa-hint">{tq(h.k, h.vars)}</p>)}
      {c.note && c.tokens && <p className="qa-hint qa-note">{tq(c.note)}</p>}
      {ask && (
        <div className="qa-confirm" role="group" aria-label={tq(ACTION_LABEL[ask])}>
          <p>{tq(CONFIRM_TEXT[ask])}</p>
          <div className="qa-confirm-btns">
            <button type="button" className="qa-btn on" disabled={busy} onClick={() => { const a = ask; setAsk(null); onAction(a); }}>{tq("confirmYes")}</button>
            <button type="button" className="qa-btn" onClick={() => setAsk(null)}>{tq("confirmNo")}</button>
          </div>
        </div>
      )}
      {notice && c.agent === "claude" && <p className="qa-hint" role="status">{notice}</p>}
    </div>
  );
}

/** Bản thuần (không hook IPC): vẽ các thẻ đã dựng sẵn. Test gọi thẳng. */
export function QuotaCards({ cards, tq, lang, busy, notice, onAction }: { cards: CardView[]; tq: Tq; lang: "vi" | "en"; busy: boolean; notice: string; onAction(a: CardAction): void }) {
  return (
    <section className="qa" aria-label={tq("regionAria")}>
      <h3 className="qa-title">{tq("title")}</h3>
      {cards.map((c) => <Card key={c.agent} c={c} tq={tq} lang={lang} busy={busy} notice={notice} onAction={onAction} />)}
    </section>
  );
}

/** Khối Hạn mức. `usage` = snapshot.usage (số sống của status line); mọi thứ còn lại do IPC quota:get lo. */
export function QuotaPanel({ usage, now }: { usage: UsageInfo[]; now: number }) {
  const { lang, tq } = useTq();
  const [quota, reload] = useQuota();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const cards = buildCards({ usage, quota, now, lang, tq });

  const run = async (a: CardAction) => {
    setBusy(true);
    setNotice("");
    try {
      const q = api("quota");
      const r = a === "disable" ? await q["statusline-disable"](true) : await q["statusline-enable"](true);
      if (r.ok) setNotice(r.backup ? tq("doneOk", { file: r.backup.replace(/^.*[\\/]/, "") }) : tq("doneNoBackup"));
      else setNotice(r.error === "bad-json" ? tq("failBad") : r.error === "too-long" ? tq("failTooLong") : tq("failOther", { msg: r.message.slice(0, 120) }));
    } catch (e) { setNotice(tq("failOther", { msg: (e as Error).message.slice(0, 120) })); }
    finally { setBusy(false); reload(); }
  };

  return <QuotaCards cards={cards} tq={tq} lang={lang} busy={busy} notice={notice} onAction={(a) => void run(a)} />;
}
