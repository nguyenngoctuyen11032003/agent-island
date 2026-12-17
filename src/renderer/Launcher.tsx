import { useCallback, useEffect, useRef, useState } from "react";
import { Chip, ErrorState, Skeleton } from "./design";
import { Icon } from "./icons";
import { launcherKey, launcherView, lt, resolveScheme, textScaleOf, type LauncherLang } from "./launcher-ui";

interface Item { id: number; kind: "app" | "file" | "calc" | "timer" | "agent" | "web"; title: string; sub: string; ext?: string }
interface Result { items: Item[]; indexing: boolean }
/** Kết quả kèm câu gõ đã sinh ra nó: chỉ báo "không có kết quả" khi kết quả đúng là của câu đang hiện. */
interface Shown extends Result { q: string; error?: string }

const ICON: Record<Item["kind"], string> = { app: "grid", file: "note", calc: "", timer: "timer", agent: "sparkle", web: "link" };
const EMPTY: Shown = { items: [], indexing: false, q: "" };
/** Ví dụ lệnh để người dùng thử ngay ở trạng thái trống (cú pháp lệnh, không dịch). */
const TRY = ["2+2", "5 min", "claude fix the tests", "g weather"];
/** Chờ quá lâu mới hiện khung xương (tránh nháy với kết quả về trong chớp mắt). */
const SLOW_MS = 180;
type LauncherSettings = { language?: string; motion?: string; ui?: { scheme?: unknown; textScale?: unknown } };

/** Launcher (Alt+Space): ứng dụng, tệp, tính toán, hẹn giờ, giao việc cho agent, tìm web. */
export function Launcher() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Shown>(EMPTY);
  const [sel, setSel] = useState(0);
  const [msg, setMsg] = useState("");
  const [lang, setLang] = useState<LauncherLang>("vi");
  const [slow, setSlow] = useState(false);
  const L = useCallback((k: Parameters<typeof lt>[1], v?: Record<string, string | number>) => lt(lang, k, v), [lang]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const seq = useRef(0);
  /** Lần chọn gần nhất là do bàn phím: chỉ khi đó mới cuộn theo (rê chuột không được làm danh sách tự trôi). */
  const byKey = useRef(false);
  const slowTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const search = useCallback(async (text: string) => {
    const my = ++seq.current;
    clearTimeout(slowTimer.current);
    slowTimer.current = setTimeout(() => { if (my === seq.current) setSlow(true); }, SLOW_MS);
    let r: Shown;
    try { r = { ...(await window.island.invoke<Result>("launcher:query", text)), q: text }; }
    catch (e) { r = { items: [], indexing: false, q: text, error: String((e as Error)?.message ?? e) }; }
    if (my !== seq.current) return; // câu gõ mới hơn đã tới
    clearTimeout(slowTimer.current); setSlow(false);
    setRes({ ...r, items: Array.isArray(r.items) ? r.items : [] }); setSel(0); byKey.current = true;
  }, []);
  useEffect(() => () => clearTimeout(slowTimer.current), []);

  // Ngôn ngữ, sáng/tối, cỡ chữ, giảm chuyển động theo cài đặt của app (trước đây launcher luôn là tiếng Việt, luôn tối).
  // Chỉ đặt khi cài đặt có giá trị: nếu người tích hợp đã đặt data-scheme/--ai-text-scale cho mọi cửa sổ thì không ghi đè.
  const syncLang = useCallback(() => {
    void window.island.invoke<{ settings?: LauncherSettings }>("state:get").then((s) => {
      const st = s?.settings;
      if (!st) return;
      if (st.language) setLang(st.language === "en" ? "en" : "vi");
      const root = document.documentElement;
      const scheme = resolveScheme(st.ui?.scheme, window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true);
      if (scheme) root.dataset.scheme = scheme;
      const scale = textScaleOf(st.ui?.textScale);
      if (scale) root.style.setProperty("--ai-text-scale", scale);
      if (st.motion === "reduced" || st.motion === "full") root.dataset.motion = st.motion; else if (st.motion === "system") delete root.dataset.motion;
    }, () => undefined);
  }, []);
  useEffect(() => { syncLang(); }, [syncLang]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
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
      if (!r.ok) setMsg(r.message || L("openFail"));
    } catch (e) { setMsg(String((e as Error)?.message ?? e)); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    // Bộ gõ (Telex/VNI/CJK) đang ghép chữ: mọi phím thuộc về bộ gõ (launcherKey trả "none").
    const a = launcherKey({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, sel, count);
    if (a.type === "none") return;
    e.preventDefault();
    if (a.type === "hide") void window.island.invoke("launcher:hide");
    else if (a.type === "move") { byKey.current = true; setSel(a.to); }
    else void run(a.index, a.alt);
  };

  const typed = q.trim();
  const settled = res.q === q;
  const view = launcherView({ typed, settled, count, error: res.error, slow, indexing: res.indexing });
  const sel$ = count ? Math.min(sel, count - 1) : 0;

  return (
    <div className="lz">
      <input ref={input} autoFocus className="lz-input" value={q} placeholder={L("placeholder")} spellCheck={false} maxLength={500}
        role="combobox" aria-expanded={count > 0} aria-controls="lz-list" aria-autocomplete="list" aria-activedescendant={count ? `lz-${res.items[sel$]!.id}` : undefined}
        aria-label={L("label")}
        onChange={(e) => { setQ(e.target.value); setMsg(""); }} onKeyDown={onKey} />
      <ul className="lz-list" id="lz-list" ref={list} role="listbox" aria-label={L("results")}>
        {res.items.map((it, i) => (
          <li key={it.id} id={`lz-${it.id}`} role="option" aria-selected={i === sel$} className={`lz-item ${i === sel$ ? "on" : ""}`}
            onMouseMove={() => { if (i !== sel) { byKey.current = false; setSel(i); } }} onClick={() => void run(i, false)}>
            <span className={`lz-ic ${it.kind}`} aria-hidden="true">{ICON[it.kind] ? <Icon name={ICON[it.kind]} size={16} /> : "="}</span>
            <span className="lz-t"><b title={it.title}>{it.title}</b>{it.sub && <small title={it.sub}>{it.sub}</small>}</span>
            {i === sel$ && <kbd aria-hidden="true">↵</kbd>}
          </li>
        ))}
      </ul>
      {/* Số kết quả cho trình đọc màn hình (lịch sự, không đọc lại từng phím gõ vì chỉ đổi khi kết quả của câu gõ về). */}
      <div className="lz-sr" role="status">{view === "results" && settled ? L("count", { n: count }) : ""}</div>
      {view === "empty" && (
        <div className="lz-state">
          <div className="ai-state ai-empty" role="status">
            <span className="ai-state-icon"><Icon name="grid" size={24} /></span>
            <p className="ai-state-title">{L("emptyTitle")}</p>
            <p className="ai-state-hint">{L("emptyHint")}</p>
            <div className="lz-try">{TRY.map((x) => <Chip key={x} onClick={() => { setQ(x); input.current?.focus(); }}>{x}</Chip>)}</div>
          </div>
        </div>
      )}
      {view === "loading" && (
        <div className="lz-state">
          <Skeleton rows={3} label={res.indexing && typed ? L("indexing") : L("loading")} />
          {res.indexing && typed && <div className="lz-note" role="status">{L("indexing")}</div>}
        </div>
      )}
      {view === "none" && <div className="lz-state"><div className="ai-state ai-empty" role="status"><p className="ai-state-title">{L("none", { q: typed })}</p><p className="ai-state-hint">{L("noneHint")}</p></div></div>}
      {view === "error" && <div className="lz-state"><ErrorState title={L("errTitle")} detail={res.error} fix={L("errFix")} retryLabel={L("retry")} onRetry={() => void search(q)} /></div>}
      <div className="lz-foot" aria-live="polite">
        {msg ? <span className="err" role="alert">{msg}</span>
          : res.indexing && typed && count > 0 ? <span>{L("indexingShort")}</span>
          : <><span><kbd>↑</kbd><kbd>↓</kbd>{L("kSelect")}</span><span><kbd>↵</kbd>{L("kOpen")}</span><span><kbd>Shift</kbd><kbd>↵</kbd>{L("kReveal")}</span><span><kbd>Esc</kbd>{L("kClose")}</span></>}
      </div>
    </div>
  );
}
