import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ErrorState, Skeleton } from "./design";
import { Icon } from "./icons";
import { DraftCard, Guide, ModeChip, ResultList, optionId } from "./launcher/LauncherParts";
import { makeLt } from "./launcher/i18n";
import { detectPrefix, HINT_KEY, lncKey, viewOf } from "./launcher/model";
import { useLauncher } from "./launcher/useLauncher";
import { useLauncherEnv } from "./launcher/useLauncherEnv";

/**
 * Launcher M8 (Prompt 12.1): MỘT ô nhập, kết quả gộp theo nhóm (tối đa 8 dòng, không cuộn), chip chế độ theo tiền tố,
 * bản nháp tin/sự kiện phải xác nhận. Dữ liệu qua `lnc:query/run/hide` (hợp đồng LauncherResponse); chưa nối thì rơi về kênh cũ.
 * Mẫu truy cập: combobox + listbox + option (role="option" nằm ở launcher/LauncherParts.tsx), nhóm role=group, aria-activedescendant (focus luôn ở ô nhập).
 */
export function Launcher() {
  const { lang, sync } = useLauncherEnv();
  const t = useMemo(() => makeLt(lang), [lang]);
  const [s, ctl] = useLauncher({ runFailText: t("runFail") });
  const input = useRef<HTMLInputElement>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  const [confirmFocused, setConfirmFocused] = useState(false);

  const focusInput = useCallback(() => { input.current?.focus(); setConfirmFocused(false); }, []);
  useEffect(() => window.island.onLauncherReset(() => { ctl.reset(); setConfirmFocused(false); input.current?.focus(); sync(); }), [ctl, sync]);

  // Ghi nhanh (phím tắt ghi chú): main hiện launcher với chữ điền sẵn, ví dụ "n ".
  useEffect(() => window.island.lnc.on("prefill", (text: unknown) => { if (typeof text === "string") { ctl.setQuery(text.slice(0, 500)); input.current?.focus(); } }), [ctl]);

  const typed = s.q.trim();
  const settled = s.resQ === s.q;
  const draft = s.res?.draft;
  const count = s.flat.rows.length;
  const prefix = detectPrefix(s.q);
  // Chip: ưu tiên chế độ do main trả về khi kết quả đúng của câu đang gõ; chưa về thì đoán theo tiền tố để phản hồi tức thì.
  const mode = settled && s.res ? s.res.mode : prefix?.mode ?? "search";
  const view = viewOf({ typed, settled, count, error: s.error !== null, slow: s.slow, indexing: !!s.res?.indexing, draft: !!draft, mode });
  const selRow = view === "results" ? s.flat.rows[Math.min(s.sel, count - 1)] : undefined;
  // Danh sách cuộn được khi chữ lớn / màn hình thấp: dòng chọn bằng phím luôn phải trong tầm nhìn.
  const selId = selRow?.id;
  useEffect(() => { if (selId !== undefined) document.getElementById(optionId(Math.min(s.sel, count - 1)))?.scrollIntoView({ block: "nearest" }); }, [selId, s.sel, count]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const a = lncKey({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode },
      { count: view === "results" ? count : 0, groupCount: s.res?.groups.length ?? 0, hasText: s.q !== "", draft: !!draft });
    if (a.type === "none") return;
    e.preventDefault();
    switch (a.type) {
      case "hide": void ctl.hide(); break;
      case "clear": ctl.setQuery(""); break;
      case "move": ctl.move(a.delta); break;
      case "edge": ctl.edge(a.to); break;
      case "group": ctl.group(a.dir); break;
      case "run": void ctl.run({ alt: a.alt }); break;
      case "focusConfirm": if (settled && confirmBtn.current && !confirmBtn.current.disabled) { confirmBtn.current.focus(); setConfirmFocused(true); } break;
    }
  };
  // Esc khi focus đang ở nút (vd Xác nhận): quay về ô nhập, không đóng ngay.
  const onRootKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== input.current && e.key === "Escape") { e.preventDefault(); focusInput(); }
  };
  const fill = useCallback((text: string) => { ctl.setQuery(text); input.current?.focus(); }, [ctl]);
  const pick = useCallback((i: number) => { ctl.select(i); void ctl.run({ index: i }); }, [ctl]);

  // Thông báo số kết quả cho trình đọc màn hình: chỉ đổi khi kết quả của câu đang gõ đã về (không đọc lại từng phím).
  const sr = confirmFocused ? t("srConfirmFocus")
    : !settled || !typed ? ""
    : view === "draft" ? t("srDraft")
    : view === "results" ? (count === 1 ? t("srCountOne") : t("srCount", { n: count }))
    : view === "none" ? t("srNone")
    : view === "hint" ? t(HINT_KEY[mode as keyof typeof HINT_KEY])
    : view === "loading" && s.res?.indexing ? t("srIndexing") : "";

  const note = s.res?.note || (s.res?.indexing && view === "results" ? t("indexingShort") : "");
  const results = view === "results";

  return (
    <div className="lnc" onKeyDown={onRootKeyDown}>
      <div className="lnc-bar">
        <span className="lnc-bar-ic" aria-hidden="true"><Icon name="search" size={20} /></span>
        {mode !== "search" && <ModeChip mode={mode} t={t} onClear={() => { ctl.setQuery(prefix ? prefix.rest : ""); input.current?.focus(); }} />}
        <input ref={input} autoFocus className="lnc-input" value={s.q} placeholder={t("placeholder")} spellCheck={false} autoComplete="off" maxLength={500}
          role="combobox" aria-expanded={results} aria-controls="lnc-list" aria-autocomplete="list" aria-haspopup="listbox"
          aria-activedescendant={results ? optionId(Math.min(s.sel, count - 1)) : undefined} aria-label={t("inputLabel")}
          onChange={(e) => ctl.setQuery(e.target.value, (e.nativeEvent as InputEvent).isComposing)} onCompositionEnd={() => ctl.commit()} onKeyDown={onKeyDown} onFocus={() => setConfirmFocused(false)} />
      </div>
      {note && <div className="lnc-note">{note}</div>}

      <div id="lnc-list" className="lnc-list" role="listbox" aria-label={t("results")} hidden={!results}>
        {results && <ResultList groups={s.res!.groups} sel={Math.min(s.sel, count - 1)} t={t} onPick={pick} onHover={ctl.select} />}
      </div>

      {view === "draft" && draft && <DraftCard draft={draft} t={t} ready={settled} busy={s.running} confirmRef={confirmBtn} onConfirm={() => void ctl.confirmDraft()} onEdit={focusInput} />}
      {view === "empty" && <Guide t={t} onFill={fill} />}
      {view === "hint" && <div className="lnc-note">{t(HINT_KEY[mode as keyof typeof HINT_KEY])}</div>}
      {view === "loading" && <div className="lnc-state"><Skeleton rows={3} label={s.res?.indexing && typed ? t("indexing") : t("loading")} />{s.res?.indexing && typed && <div className="lnc-note">{t("indexing")}</div>}</div>}
      {view === "none" && <div className="lnc-state"><div className="ai-state ai-empty" role="status"><p className="ai-state-title">{t("noneTitle", { q: typed })}</p><p className="ai-state-hint">{t("noneHint")}</p></div></div>}
      {view === "error" && <div className="lnc-state"><ErrorState title={t("errTitle")} detail={s.error ?? undefined} fix={t("errFix")} retryLabel={t("retry")} onRetry={() => ctl.retry()} /></div>}

      <div className="lnc-sr" role="status" aria-live="polite" aria-atomic="true">{sr}</div>
      <div className="lnc-foot">
        {s.msg ? <span className={s.msgOk ? "lnc-msg" : "lnc-msg is-err"} role={s.msgOk ? "status" : "alert"}>{s.msg}</span>
          : s.running ? <span>{t("running")}</span>
          : <>
            {results && <span><kbd>{t("keyUp")}</kbd><kbd>{t("keyDown")}</kbd>{t("kMove")}</span>}
            {results && (s.res?.groups.length ?? 0) >= 2 && <span><kbd>{t("keyTab")}</kbd>{t("kGroup")}</span>}
            {results && <span><kbd>{t("keyEnter")}</kbd>{selRow?.hint || t("kRun")}</span>}
            {results && selRow?.altHint && <span><kbd>{t("keyCtrlEnter")}</kbd>{selRow.altHint}</span>}
            {view === "draft" && settled && <span><kbd>{t("keyEnter")}</kbd>{confirmFocused ? t("kConfirm") : t("kToConfirm")}</span>}
            <span><kbd>{t("keyEsc")}</kbd>{confirmFocused ? t("kBack") : s.q ? t("kClear") : t("kClose")}</span>
          </>}
      </div>
    </div>
  );
}
