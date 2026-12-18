import { useEffect, useRef, useState } from "react";
import type { Lang } from "./i18n";
import { Button, Sheet } from "./design";
import { st } from "./settings-i18n";
import { shouldFilter, splitHighlight, type SearchHit, type SearchResult } from "./settings-ui-search";
import { isImeKey } from "./i18n/ime";

/* Phần "khung" của trang Cài đặt: ô tìm kiếm, danh sách kết quả, hộp thoại đặt lại toàn bộ. Logic nằm ở settings-model/-cfg (thuần). */

function Magnifier() {
  return <svg className="sx-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>;
}

/**
 * Ô tìm kiếm. IME-safe: trong lúc gõ dở bằng bộ gõ (composition) chỉ cập nhật chữ hiển thị, KHÔNG báo `onQuery`;
 * báo lại khi chốt (compositionend). Enter mở kết quả đầu, Esc xóa (hoặc, khi đã trống, trả focus về trang), mũi tên xuống vào danh sách kết quả.
 */
export function SearchBox({ lang, value, onQuery, onEnter, onDown, inputRef }: { lang: Lang; /** Truy vấn đã chốt của cha; về "" thì ô tự xóa (sau khi chọn kết quả). */ value: string; onQuery(q: string): void; onEnter(): void; onDown(): void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState("");
  const composing = useRef(false);
  const set = (v: string) => { setText(v); onQuery(v); };
  useEffect(() => { if (value === "") setText(""); }, [value]);
  return (
    <div className="sx-box" role="search">
      <Magnifier />
      <input ref={inputRef} type="search" className="sx-in" value={text} placeholder={st(lang, "search.placeholder")} aria-label={st(lang, "search.label")} aria-describedby="sx-hint" autoComplete="off" spellCheck={false} enterKeyHint="search"
        onChange={(e) => { setText(e.target.value); if (shouldFilter(composing.current || !!(e.nativeEvent as InputEvent).isComposing)) onQuery(e.target.value); }}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={(e) => { composing.current = false; onQuery(e.currentTarget.value); }}
        onKeyDown={(e) => {
          if (isImeKey(e) || composing.current) return; // Enter/Esc của bộ gõ thuộc về bộ gõ
          if (e.key === "Enter") { e.preventDefault(); onEnter(); }
          else if (e.key === "ArrowDown") { e.preventDefault(); onDown(); }
          else if (e.key === "Escape" && text) { e.preventDefault(); e.stopPropagation(); set(""); }
        }} />
      {text && <button type="button" className="sx-x" aria-label={st(lang, "search.clear")} title={st(lang, "search.clear")} onClick={() => { set(""); inputRef.current?.focus(); }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>}
      <span id="sx-hint" className="ai-sr">{st(lang, "search.hint")}</span>
    </div>
  );
}

function Marked({ text, query }: { text: string; query: string }) {
  return <>{splitHighlight(text, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

/** Danh sách kết quả: mỗi mục là một nút (Tab/mũi tên/Enter), có dòng phụ "Nhóm › Trang › Mục"; thông báo số kết quả cho trình đọc màn hình. */
export function SearchResults({ lang, query, result, crumb, onPick, onShowAdvanced, backToInput }: {
  lang: Lang; query: string; result: SearchResult; crumb(h: SearchHit): string; onPick(h: SearchHit): void; onShowAdvanced(): void; backToInput(): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const move = (from: HTMLElement, dir: 1 | -1) => {
    const btns = [...(list.current?.querySelectorAll<HTMLButtonElement>("button.sx-hit") ?? [])];
    const i = btns.indexOf(from as HTMLButtonElement);
    const n = btns[i + dir];
    if (n) n.focus(); else if (dir === -1) backToInput();
  };
  const { hits, hiddenAdvanced } = result;
  return (
    <section className="sx-results" aria-label={st(lang, "search.results")}>
      <p className="sx-count" role="status">{hits.length ? st(lang, "search.count", { n: hits.length }) : st(lang, "search.none", { q: query.trim() })}</p>
      {hits.length > 0 && (
        <ul ref={list} className="sx-list">
          {hits.map((h) => (
            <li key={h.entry.id}>
              <button type="button" className="sx-hit" onClick={() => onPick(h)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); move(e.currentTarget, 1); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); move(e.currentTarget, -1); }
                  else if (e.key === "Escape") { e.preventDefault(); backToInput(); }
                }}>
                <span className="sx-hit-t"><Marked text={h.entry.label} query={query} /></span>
                <span className="sx-hit-s">{crumb(h)}</span>
                {h.entry.desc && h.field === "desc" && <span className="sx-hit-d"><Marked text={h.entry.desc} query={query} /></span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits.length === 0 && <p className="sx-hint">{st(lang, "search.noneHint")}</p>}
      {hiddenAdvanced > 0 && <p className="sx-hint">{st(lang, "search.hiddenAdv", { n: hiddenAdvanced })} <button type="button" className="sx-link" onClick={onShowAdvanced}>{st(lang, "search.showAdv")}</button></p>}
    </section>
  );
}

/** Hộp thoại xác nhận "Đặt lại toàn bộ" (tờ trượt có bẫy focus, Esc đóng). Chỉ nút xác nhận mới gọi `onConfirm`. */
export function ResetAllSheet({ lang, open, running, error, onCancel, onConfirm }: { lang: Lang; open: boolean; running: boolean; error?: string; onCancel(): void; onConfirm(): void }) {
  return (
    <Sheet open={open} title={st(lang, "reset.allTitle")} closeLabel={st(lang, "reset.close")} onClose={() => { if (!running) onCancel(); }}
      footer={<>
        <Button variant="ghost" onClick={onCancel} disabled={running} data-autofocus>{st(lang, "reset.cancel")}</Button>
        <Button variant="danger" onClick={onConfirm} loading={running}>{running ? st(lang, "reset.running") : st(lang, "reset.allConfirm")}</Button>
      </>}>
      <p className="sx-sheet-p">{st(lang, "reset.allBody")}</p>
      {error && <p className="sx-sheet-err" role="alert">{error}</p>}
    </Sheet>
  );
}
