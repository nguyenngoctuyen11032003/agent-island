// Khối "Hạn mức" của tab Agent: Claude và Codex cùng một kiểu (thanh % + giờ đặt lại + "đầy sau…" + token đã dùng hôm nay/5 giờ/7 ngày).
// Không có số thì nói rõ vì sao kèm hướng dẫn một dòng (không im lặng). Nguồn: snapshot.usage (status line Claude) + IPC quota:get.
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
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
    <div className={`qa-row ${b.tone}`} title={b.valueText}>
      <span className="qa-win">{b.label}</span>
      <div className="qa-bar" role="meter" aria-label={b.aria} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, b.pct)} aria-valuetext={b.valueText}>
        <i className="qa-fill" style={{ width: `${b.width}%` }} />
      </div>
      <b className="qa-pct">{b.pct}%</b>
      {b.flag && <em className="qa-flag">{b.flag}</em>}
    </div>
  );
}

const ACTION_LABEL = { enable: "actEnable", chain: "actChain", disable: "actDisable" } as const;
const CONFIRM_TEXT = { enable: "confirmNone", chain: "confirmForeign", disable: "confirmDisable" } as const;

function Card({ c, tq, lang, onAction, busy, notice }: { c: CardView; tq: Tq; lang: "vi" | "en"; onAction(a: CardAction): void; busy: boolean; notice: string }) {
  const [ask, setAsk] = useState<CardAction | null>(null);
  const tip = [c.source ? tq(c.source) : "", c.updated !== undefined ? tq("updated", { time: clock(c.updated, lang) }) : ""].filter(Boolean).join(" · ");
  return (
    <div className={`qa-card ${c.stale ? "stale" : ""}`} data-agent={c.agent}>
      <div className="qa-head" title={tip}>
        <h4 className="qa-name">{c.name}</h4>
        {c.action && !ask && (
          <button type="button" className="qa-btn" disabled={busy} onClick={() => setAsk(c.action!)}>{tq(ACTION_LABEL[c.action])}</button>
        )}
      </div>
      {c.bars.map((b) => <Bar key={b.key} b={b} />)}
      {c.bars.length === 0 && c.mode !== "off" && <p className="qa-empty" role="status">{tq("noData")}</p>}
      {c.bars.length === 0 && c.hints.slice(0, 1).map((h) => <p key={h.k} className="qa-hint">{tq(h.k, h.vars)}</p>)}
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
export function QuotaCards({ cards, tq, lang, busy, notice, onAction, id }: { cards: CardView[]; tq: Tq; lang: "vi" | "en"; busy: boolean; notice: string; onAction(a: CardAction): void; id?: string }) {
  return (
    <section id={id} className="qa" aria-label={tq("regionAria")}>
      <h3 className="qa-title">{tq("title")}</h3>
      {cards.map((c) => <Card key={c.agent} c={c} tq={tq} lang={lang} busy={busy} notice={notice} onAction={onAction} />)}
    </section>
  );
}

const R = 9, LEN = 2 * Math.PI * R;
/** Nút tròn nhỏ: cung = mức CAO NHẤT trong mọi cửa sổ; sắp hết/đã hết có thêm dấu chấm than (không chỉ đổi màu). Nhãn đọc và tooltip nói đủ từng agent. */
export function QuotaButton({ cards, tq, open, controls, onToggle }: { cards: CardView[]; tq: Tq; open: boolean; controls: string; onToggle(): void }) {
  const tops = cards.flatMap((c) => (c.bars.length ? [{ name: c.name, bar: c.bars.reduce((a, b) => (b.pct > a.pct ? b : a)) }] : []));
  const top = tops.reduce<BarView | null>((a, x) => (!a || x.bar.pct > a.pct ? x.bar : a), null);
  const label = tq("btnAria", { sum: tops.length ? tops.map((x) => `${tq("btnItem", { name: x.name, pct: x.bar.pct })}${x.bar.flag ? ` (${x.bar.flag})` : ""}`).join(", ") : tq("noData") });
  const p = Math.min(100, Math.max(0, top?.pct ?? 0));
  return (
    <button type="button" className={`qa-toggle ${top?.tone ?? "none"}`} aria-expanded={open} aria-controls={open ? controls : undefined} aria-label={label} title={label} onClick={onToggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle className="qa-r-bg" cx="12" cy="12" r={R} />
        {p > 0 && <circle className="qa-r-fg" cx="12" cy="12" r={R} strokeDasharray={`${(LEN * p) / 100} ${LEN}`} transform="rotate(-90 12 12)" />}
        {top && top.tone !== "ok" ? <path className="qa-r-mk" d="M12 7.8v5M12 15.8h.01" /> : <path className="qa-r-mk" d="M12 12.6 14.8 9.4M12 12.6h.01" />}
      </svg>
    </button>
  );
}

/** Hạn mức: nút nhỏ + khối chi tiết (mặc định đóng). `usage` = snapshot.usage (số sống của status line); mọi thứ còn lại do IPC quota:get lo. */
export function useQuotaPanel(usage: UsageInfo[], now: number): { button: ReactNode; panel: ReactNode } {
  const { lang, tq } = useTq();
  const [quota, reload] = useQuota();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const id = useId();
  // Khối chi tiết mở ra dưới thanh giao việc, thường nằm khuất: cuộn tới sau khi khung island đã nở.
  useEffect(() => {
    if (!open) return;
    const tm = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "nearest" }), 60);
    return () => clearTimeout(tm);
  }, [open, id]);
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

  return {
    button: <QuotaButton cards={cards} tq={tq} open={open} controls={id} onToggle={() => setOpen((v) => !v)} />,
    panel: open ? <QuotaCards id={id} cards={cards} tq={tq} lang={lang} busy={busy} notice={notice} onAction={(x) => void run(x)} /> : null,
  };
}
