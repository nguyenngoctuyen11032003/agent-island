import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

interface Item { id: number; kind: "app" | "file" | "calc" | "timer" | "agent" | "web"; title: string; sub: string; ext?: string }
interface Result { items: Item[]; indexing: boolean }
/** Kết quả kèm câu gõ đã sinh ra nó: chỉ báo "không có kết quả" khi kết quả đúng là của câu đang hiện. */
interface Shown extends Result { q: string; error?: string }

const ICON: Record<Item["kind"], string> = { app: "grid", file: "note", calc: "", timer: "timer", agent: "sparkle", web: "link" };
const EMPTY: Shown = { items: [], indexing: false, q: "" };
const PAGE = 5;

/** Launcher (Alt+Space): ứng dụng, tệp, tính toán, hẹn giờ, giao việc cho agent, tìm web. */
export function Launcher() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Shown>(EMPTY);
  const [sel, setSel] = useState(0);
  const [msg, setMsg] = useState("");
  const [vi, setVi] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const seq = useRef(0);
  /** Lần chọn gần nhất là do bàn phím: chỉ khi đó mới cuộn theo (rê chuột không được làm danh sách tự trôi). */
  const byKey = useRef(false);

  const search = useCallback(async (text: string) => {
    const my = ++seq.current;
    let r: Shown;
    try { r = { ...(await window.island.invoke<Result>("launcher:query", text)), q: text }; }
    catch (e) { r = { items: [], indexing: false, q: text, error: String((e as Error)?.message ?? e) }; }
    if (my !== seq.current) return; // câu gõ mới hơn đã tới
    setRes({ ...r, items: Array.isArray(r.items) ? r.items : [] }); setSel(0); byKey.current = true;
  }, []);

  // Ngôn ngữ theo cài đặt của app (trước đây launcher luôn là tiếng Việt).
  const syncLang = useCallback(() => {
    void window.island.invoke<{ settings?: { language?: string } }>("state:get").then((s) => { if (s?.settings?.language) setVi(s.settings.language !== "en"); }, () => undefined);
  }, []);
  useEffect(() => { syncLang(); }, [syncLang]);
  useEffect(() => window.island.onLauncherReset(() => { setQ(""); setRes(EMPTY); setMsg(""); setSel(0); input.current?.focus(); syncLang(); }), [syncLang]);
  useEffect(() => { void search(q); }, [q, search]);
  // Chỉ mục còn đang dựng: thử lại để kết quả file hiện ra ngay khi xong.
  useEffect(() => { if (!res.indexing || !q.trim()) return; const t = setTimeout(() => void search(q), 1500); return () => clearTimeout(t); }, [res, q, search]);
  // Mục đang chọn luôn nằm trong vùng nhìn thấy khi đi bằng phím mũi tên.
  useEffect(() => {
    if (!byKey.current) return;
    list.current?.querySelector<HTMLElement>(".lz-item.on")?.scrollIntoView({ block: "nearest" });
  }, [sel, res]);

  const count = res.items.length;
  const run = async (i: number, alt: boolean) => {
    const it = res.items[i];
    if (!it) return;
    try {
      const r = await window.island.invoke<{ ok: boolean; message: string }>("launcher:run", it.id, alt);
      if (!r.ok) setMsg(r.message || (vi ? "Không mở được." : "Could not open it."));
    } catch (e) { setMsg(String((e as Error)?.message ?? e)); }
  };
  const go = (n: number) => { byKey.current = true; setSel(count ? Math.max(0, Math.min(count - 1, n)) : 0); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); void window.island.invoke("launcher:hide"); }
    else if (e.key === "ArrowDown") { e.preventDefault(); go(sel + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); go(sel - 1); }
    else if (e.key === "PageDown") { e.preventDefault(); go(sel + PAGE); }
    else if (e.key === "PageUp") { e.preventDefault(); go(sel - PAGE); }
    else if (e.key === "Home" && e.ctrlKey) { e.preventDefault(); go(0); }
    else if (e.key === "End" && e.ctrlKey) { e.preventDefault(); go(count - 1); }
    else if (e.key === "Enter") { e.preventDefault(); void run(sel, e.shiftKey || e.altKey); }
  };

  const typed = q.trim();
  const settled = res.q === q;
  const nothing = !!typed && settled && count === 0;
  const status = res.error ? res.error
    : nothing ? (res.indexing ? (vi ? "Đang lập chỉ mục tệp, kết quả sẽ hiện khi xong." : "Indexing files; results appear when it finishes.") : (vi ? `Không có kết quả cho “${typed}”` : `No results for “${typed}”`))
    : "";

  return (
    <div className="lz">
      <input ref={input} autoFocus className="lz-input" value={q} placeholder={vi ? "Ứng dụng, tệp, 2+2, 5 min, claude …, g …" : "Apps, files, 2+2, 5 min, claude …, g …"} spellCheck={false} maxLength={500}
        role="combobox" aria-expanded={count > 0} aria-controls="lz-list" aria-autocomplete="list" aria-activedescendant={count ? `lz-${res.items[Math.min(sel, count - 1)]!.id}` : undefined}
        aria-label={vi ? "Tìm nhanh" : "Quick search"}
        onChange={(e) => { setQ(e.target.value); setMsg(""); }} onKeyDown={onKey} />
      <ul className="lz-list" id="lz-list" ref={list} role="listbox" aria-label={vi ? "Kết quả" : "Results"}>
        {res.items.map((it, i) => (
          <li key={it.id} id={`lz-${it.id}`} role="option" aria-selected={i === sel} className={`lz-item ${i === sel ? "on" : ""}`}
            onMouseMove={() => { if (i !== sel) { byKey.current = false; setSel(i); } }} onClick={() => void run(i, false)}>
            <span className={`lz-ic ${it.kind}`} aria-hidden="true">{ICON[it.kind] ? <Icon name={ICON[it.kind]} size={16} /> : "="}</span>
            <span className="lz-t"><b title={it.title}>{it.title}</b>{it.sub && <small title={it.sub}>{it.sub}</small>}</span>
            {i === sel && <kbd aria-hidden="true">↵</kbd>}
          </li>
        ))}
      </ul>
      {status && <div className={`lz-empty ${res.error ? "err" : ""}`} role="status">{status}</div>}
      <div className="lz-foot" aria-live="polite">
        {msg ? <span className="err" role="alert">{msg}</span>
          : res.indexing && typed && count > 0 ? <span>{vi ? "Đang lập chỉ mục tệp…" : "Indexing files…"}</span>
          : <><span><kbd>↑</kbd><kbd>↓</kbd>{vi ? "chọn" : "select"}</span><span><kbd>↵</kbd>{vi ? "mở" : "open"}</span><span><kbd>Shift</kbd><kbd>↵</kbd>{vi ? "hiện trong thư mục" : "show in folder"}</span><span><kbd>Esc</kbd>{vi ? "đóng" : "close"}</span></>}
      </div>
    </div>
  );
}
