import { useEffect, useId, useRef, useState } from "react";
import type { ContextChoice, OutgoingItem, OutgoingPreviewResult, RedactionKind } from "../../core/prompt-guard";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { fmt } from "./hooks";
import { fmtChars, groupOf, includedGroups, maskedCount, toChoice, toggleId, type CtxPrefs, type SourceGroup } from "./outgoing-model";
import * as io from "./transport";

const KIND_KEY = { otp: "otp", password: "password", "recovery-code": "recovery", card: "card", token: "token", "secret-key": "secret", "id-number": "id", iban: "iban" } as const satisfies Record<RedactionKind, string>;
const REASON_KEY = { off: "off", "not-relevant": "notRelevant", "not-selected": "notSelected", "inbox-opt-out": "optOut", empty: "empty" } as const satisfies Record<NonNullable<OutgoingItem["reason"]>, string>;

/**
 * Hàng "Sẽ gửi: …" trên ô nhập: cho biết CHÍNH XÁC những gì sẽ ghép vào lời nhắc (cùng hàm ghép với lúc gửi thật, qua chat:preview),
 * thu gọn được; bật/tắt từng nguồn (trạng thái agent, lịch); tin riêng tư từ hộp thư mặc định không có mặt, chỉ gửi mục bạn tích chọn.
 * Kênh chat:preview chưa nối / lỗi → không hiện gì (không chặn việc gửi).
 */
export function Outgoing({ convId, text, ctx, onCtx, inboxPick, onInboxPick, disabled }: {
  convId: string | null; text: string; ctx: CtxPrefs; onCtx(c: CtxPrefs): void; inboxPick: string[]; onInboxPick(ids: string[]): void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<OutgoingPreviewResult | null>(null);
  const seq = useRef(0);
  const choice: ContextChoice = toChoice(ctx, inboxPick);
  const key = JSON.stringify(choice);

  // Xem trước (debounce): câu hỏi đang gõ + lựa chọn. Kết quả cũ về muộn bị bỏ.
  useEffect(() => {
    const q = text.trim();
    if (!q || disabled) { seq.current++; setData(null); return; }
    const id = ++seq.current;
    const tm = setTimeout(() => { void io.preview(convId, q, JSON.parse(key) as ContextChoice).then((r) => { if (id === seq.current) setData(r); }); }, 300);
    return () => clearTimeout(tm);
  }, [convId, text, key, disabled]);
  useEffect(() => () => { seq.current++; }, []);
  if (!data) return null;
  return <OutgoingView data={data} ctx={ctx} onCtx={onCtx} inboxPick={inboxPick} onInboxPick={onInboxPick} open={open} onOpen={setOpen} />;
}

/** Phần hiển thị thuần (kiểm thử được bằng react-dom/server). */
export function OutgoingView({ data, ctx, onCtx, inboxPick, onInboxPick, open, onOpen }: {
  data: OutgoingPreviewResult; ctx: CtxPrefs; onCtx(c: CtxPrefs): void; inboxPick: string[]; onInboxPick(ids: string[]): void; open: boolean; onOpen(o: boolean): void;
}) {
  const t = useT();
  const bodyId = useId();
  const groups = includedGroups(data.items);
  const masked = maskedCount(data.items);
  const label = (g: SourceGroup) => t(`assistant.src_${g}`);
  const summary = groups.filter((g) => g !== "history").map(label).join(" · ") || t("assistant.willSendOnly");
  const inbox = data.sources.find((s) => s.id === "inbox");
  const toggle = (g: "agents" | "calendar" | "memory") => onCtx({ ...ctx, [g]: g === "memory" ? ctx.memory === false : !ctx[g] });

  const redText = (it: OutgoingItem) => it.redactions.map((r) => `${t(`assistant.kind_${KIND_KEY[r.kind]}`)} ×${r.count}`).join(", ");
  const meta = (it: OutgoingItem) => (it.included ? fmt(t("assistant.chars"), { n: fmtChars(it.chars) }) : t(`assistant.reason_${REASON_KEY[it.reason ?? "off"]}`));
  const rows = data.items.filter((i) => groupOf(i.id) !== "inbox");

  return (
    <div className="asp-out" role="group" aria-label={t("assistant.willSend")}>
      <button type="button" className="asp-sum" aria-expanded={open} aria-controls={bodyId} title={t(open ? "assistant.willSendHide" : "assistant.willSendHelp")} onClick={() => onOpen(!open)}>
        <span className="asp-ic" aria-hidden="true"><Icon name="shield" size={12} /></span>
        <span className="asp-lbl">{t("assistant.willSend")}:</span>
        <span className="asp-list">{summary}</span>
        {masked > 0 && <span className="asp-badge">{fmt(t("assistant.maskedN"), { n: masked })}</span>}
        <span className={`asp-chev ${open ? "up" : ""}`} aria-hidden="true"><Icon name="chev" size={12} /></span>
      </button>
      {open && (
        <div className="asp-body" id={bodyId}>
          <ul className="asp-rows">
            {rows.map((it) => {
              const g = groupOf(it.id);
              const switchable = g === "agents" || g === "calendar" || g === "memory";
              return (
                <li key={it.id} className={`asp-row ${it.included ? "on" : "off"}`}>
                  {switchable ? (
                    <label className="asp-check"><input type="checkbox" checked={g === "memory" ? ctx.memory !== false : ctx[g as "agents" | "calendar"]} onChange={() => toggle(g as "agents" | "calendar" | "memory")} aria-label={fmt(t("assistant.sendSource"), { src: label(g) })} /><span>{label(g)}</span></label>
                  ) : <span className="asp-name">{label(g)}</span>}
                  <span className="asp-meta">{meta(it)}</span>
                  {it.included && it.redactions.length > 0 && <span className="asp-red" title={redText(it)}>{fmt(t("assistant.maskedN"), { n: it.redactions.reduce((a, r) => a + r.count, 0) })}: {redText(it)}</span>}
                  {it.included && it.sample && (
                    <details className="asp-det"><summary>{t("assistant.sampleShow")}</summary><pre className="asp-sample sens">{it.sample}</pre></details>
                  )}
                </li>
              );
            })}
          </ul>
          {inbox?.available && (
            <div className="asp-inbox">
              <div className="asp-inbox-t">{t("assistant.inboxTitle")}</div>
              <div className="asp-hint">{t("assistant.inboxHint")}</div>
              {inbox.items?.length ? (
                <ul className="asp-rows">
                  {inbox.items.map((m) => (
                    <li key={m.id} className="asp-row">
                      <label className={`asp-check ${m.sensitive ? "dis" : ""}`}>
                        <input type="checkbox" checked={inboxPick.includes(m.id)} disabled={m.sensitive} onChange={() => onInboxPick(toggleId(inboxPick, m.id))} />
                        <span className="sens">{m.label}</span>
                      </label>
                      {m.sensitive && <span className="asp-meta">{t("assistant.inboxSensitive")}</span>}
                    </li>
                  ))}
                </ul>
              ) : <div className="asp-hint">{t("assistant.inboxEmpty")}</div>}
            </div>
          )}
          <div className="asp-foot">{fmt(t("assistant.totalChars"), { n: data.total })} · {masked > 0 ? fmt(t("assistant.maskedN"), { n: masked }) : t("assistant.maskedNone")}</div>
        </div>
      )}
    </div>
  );
}
