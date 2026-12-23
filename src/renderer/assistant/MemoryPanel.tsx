import { useEffect, useId, useRef, useState } from "react";
import { MEMORY_MAX_CHARS, MEMORY_MAX_ITEMS } from "../../core/memory";
import { useT } from "../i18n";
import { isRealKey } from "../i18n/ime";
import { ConfirmButton } from "../settings-ui";
import { fmt } from "./hooks";
import * as io from "./transport";
import "../settings-tabs/assistant-settings.css";

/**
 * Cài đặt › Trợ lý › "Ghi nhớ": xem / thêm / sửa / xóa các câu trợ lý được nhớ về bạn (≤ 50 mục × 300 ký tự).
 * Không có gì tự ghi vào đây; mục chỉ có khi bạn tự thêm hoặc xác nhận thẻ "hãy nhớ …" trong cuộc trò chuyện.
 */
export function MemoryPanel() {
  const t = useT();
  const [items, setItems] = useState<io.MemoryRow[] | null | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const inId = useId();
  const addRef = useRef<HTMLInputElement>(null);
  const reload = () => io.memoryList().then(setItems);
  useEffect(() => { void reload(); }, []);

  const fail = (m: string) => setMsg(m || t("assistant.mem_failed"));
  const add = async () => {
    const r = await io.memoryAdd(draft);
    if (r.ok) { setDraft(""); setMsg(""); await reload(); addRef.current?.focus(); } else fail(r.message);
  };
  const save = async () => {
    if (!editing) return;
    const r = await io.memoryUpdate(editing.id, editing.text);
    if (r.ok) { setEditing(null); setMsg(""); await reload(); } else fail(r.message);
  };
  const del = async (id: string) => { if (await io.memoryRemove(id)) { setMsg(""); await reload(); } else fail(""); };
  const clear = async () => { if (await io.memoryClear()) { setConfirmClear(false); setMsg(""); await reload(); } else fail(""); };

  if (items === undefined) return <p className="asp-hint" role="status">…</p>;
  if (items === null) return <p className="asp-hint">{t("assistant.mem_unavailable")}</p>;
  const full = items.length >= MEMORY_MAX_ITEMS;
  return (
    <section className="asp-mem" aria-label={t("assistant.mem_title")}>
      <p className="asp-hint">{fmt(t("assistant.mem_count"), { n: items.length, max: MEMORY_MAX_ITEMS })}</p>
      {items.length === 0 && <p className="asp-hint">{t("assistant.mem_empty")}</p>}
      <ul className="asp-rows">
        {items.map((m) => (
          <li key={m.id} className="asp-row">
            {editing?.id === m.id ? (
              <>
                <input type="text" className="sens" value={editing.text} maxLength={MEMORY_MAX_CHARS} aria-label={t("assistant.mem_edit")} autoFocus
                  onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                  onKeyDown={(e) => { if (isRealKey(e)) void save(); else if (e.key === "Escape") setEditing(null); }} />
                <button type="button" className="aix-mini pri" onClick={() => void save()}>{t("assistant.mem_save")}</button>
                <button type="button" className="aix-mini" onClick={() => setEditing(null)}>{t("assistant.mem_cancel")}</button>
              </>
            ) : (
              <>
                <span className="asp-name sens">{m.text}</span>
                <button type="button" className="aix-mini" onClick={() => setEditing({ id: m.id, text: m.text })} aria-label={`${t("assistant.mem_edit")}: ${m.text}`}>{t("assistant.mem_edit")}</button>
                <ConfirmButton className="aix-mini" label={t("assistant.mem_delete")} confirm={t("assistant.mem_deleteYes")} name={m.text} onConfirm={() => del(m.id)} />
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="asp-row">
        <label htmlFor={inId} className="asp-hint">{t("assistant.mem_addLabel")}</label>
        <input id={inId} ref={addRef} type="text" className="sens" value={draft} maxLength={MEMORY_MAX_CHARS} disabled={full} placeholder={t("assistant.mem_placeholder")}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (isRealKey(e) && draft.trim()) void add(); }} />
        <button type="button" className="aix-mini pri" disabled={full || !draft.trim()} onClick={() => void add()}>{t("assistant.mem_add")}</button>
      </div>
      {full && <p className="asp-hint">{t("assistant.mem_full")}</p>}
      {items.length > 0 && (confirmClear ? (
        <div className="asp-row" role="group" aria-label={t("assistant.mem_clear")}>
          <span className="asp-hint">{t("assistant.mem_clearAsk")}</span>
          <button type="button" className="aix-mini pri" onClick={() => void clear()}>{t("assistant.mem_clearYes")}</button>
          <button type="button" className="aix-mini" onClick={() => setConfirmClear(false)}>{t("assistant.mem_cancel")}</button>
        </div>
      ) : <button type="button" className="aix-mini" onClick={() => setConfirmClear(true)}>{t("assistant.mem_clear")}</button>)}
      <div className="asp-hint" role="status" aria-live="polite">{msg}</div>
    </section>
  );
}
