import { useCallback, useEffect, useRef, useState } from "react";

interface Item { id: number; kind: "app" | "file" | "calc" | "timer" | "agent" | "web"; title: string; sub: string; ext?: string }
interface Result { items: Item[]; indexing: boolean }

const ICON: Record<Item["kind"], string> = { app: "▣", file: "▤", calc: "=", timer: "◔", agent: "✦", web: "↗" };

/** Launcher (Alt+Space): ứng dụng, tệp, tính toán, hẹn giờ, giao việc cho agent, tìm web. */
export function Launcher() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Result>({ items: [], indexing: false });
  const [sel, setSel] = useState(0);
  const [msg, setMsg] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const search = useCallback(async (text: string) => {
    const my = ++seq.current;
    const r = await window.island.invoke<Result>("launcher:query", text);
    if (my !== seq.current) return; // câu gõ mới hơn đã tới
    setRes(r); setSel(0);
  }, []);

  useEffect(() => window.island.onLauncherReset(() => { setQ(""); setRes({ items: [], indexing: false }); setMsg(""); setSel(0); input.current?.focus(); }), []);
  useEffect(() => { void search(q); }, [q, search]);
  // Chỉ mục còn đang dựng: thử lại để kết quả file hiện ra ngay khi xong.
  useEffect(() => { if (!res.indexing || !q.trim()) return; const t = setTimeout(() => void search(q), 1500); return () => clearTimeout(t); }, [res, q, search]);

  const run = async (i: number, alt: boolean) => {
    const it = res.items[i];
    if (!it) return;
    const r = await window.island.invoke<{ ok: boolean; message: string }>("launcher:run", it.id, alt);
    if (!r.ok) setMsg(r.message);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); void window.island.invoke("launcher:hide"); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(res.items.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); void run(sel, e.shiftKey || e.altKey); }
  };

  return (
    <div className="lz">
      <input ref={input} autoFocus className="lz-input" value={q} placeholder="Ứng dụng, tệp, 2+2, 5 min, claude …, g …" spellCheck={false} maxLength={500}
        onChange={(e) => { setQ(e.target.value); setMsg(""); }} onKeyDown={onKey} />
      <ul className="lz-list" role="listbox">
        {res.items.map((it, i) => (
          <li key={it.id} role="option" aria-selected={i === sel} className={`lz-item ${i === sel ? "on" : ""}`} onMouseMove={() => setSel(i)} onClick={() => void run(i, false)}>
            <span className={`lz-ic ${it.kind}`}>{ICON[it.kind]}</span>
            <span className="lz-t"><b>{it.title}</b><small>{it.sub}</small></span>
            {i === sel && <kbd>↵</kbd>}
          </li>
        ))}
      </ul>
      <div className="lz-foot">{msg ? <span className="err">{msg}</span> : res.indexing && q.trim() ? "Đang lập chỉ mục tệp…" : "↵ mở · Shift+↵ hiện trong thư mục · Esc đóng"}</div>
    </div>
  );
}
