import { createContext, useContext, useEffect, useState } from "react";

/* Khối giao diện dùng chung cho trang Cài đặt (tách từ Settings.tsx ở Phase 0 để các tab tính năng dùng lại, không đổi hành vi). */

export function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return <section className="grp">{title && <h3>{title}</h3>}<div className="card-box">{children}</div></section>;
}
/** Tên của hàng hiện tại: công tắc / ô nhập trong hàng dùng làm nhãn cho trình đọc màn hình. */
const RowTitle = createContext("");
export function Row({ title, desc, children, stack, tip, icon }: { title: string; desc?: React.ReactNode; children?: React.ReactNode; stack?: boolean; tip?: string; icon?: React.ReactNode }) {
  return (
    <RowTitle.Provider value={title}>
    <div className={`srow ${stack ? "stack" : ""}`} title={tip}>
      {icon}
      <div className="stx"><div className="st">{title}</div>{desc && <div className="sd">{desc}</div>}</div>
      {children && <div className={stack ? "sfull" : "sc"}>{children}</div>}
    </div>
    </RowTitle.Provider>
  );
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) {
  const rowTitle = useContext(RowTitle);
  return <button className={`tg ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={rowTitle || label} onClick={() => onChange(!on)} />;
}
/** Thanh trượt: kéo thì xem trước ngay (local), thả tay mới lưu (không ghi file liên tục). */
export function Slider({ v, min, max, unit, label, onCommit, onPreview }: { v: number; min: number; max: number; unit: string; label: string; onCommit(n: number): void; onPreview?(n: number): void }) {
  const [x, setX] = useState(v);
  const [drag, setDrag] = useState(false);
  useEffect(() => { if (!drag) setX(v); }, [v, drag]);
  const commit = () => { setDrag(false); if (x !== v) onCommit(x); };
  return (
    <span className="sl">
      <input type="range" min={min} max={max} value={x} aria-label={label} style={{ ["--p" as string]: `${((x - min) / (max - min)) * 100}%` }}
        onChange={(e) => { setDrag(true); setX(+e.target.value); onPreview?.(+e.target.value); }}
        onPointerUp={commit} onKeyUp={commit} onBlur={() => drag && commit()} />
      <output>{x}{unit}</output>
    </span>
  );
}

/** Ô số: gõ tự do, chỉ lưu khi rời ô / Enter; giá trị trống hoặc ngoài khoảng được kẹp lại, không bao giờ lưu NaN. */
export function Num({ v, set, min, max, unit, label }: { v: number; set(n: number): void; min?: number; max?: number; unit?: string; label?: string }) {
  const rowTitle = useContext(RowTitle);
  const name = label || rowTitle || undefined;
  const [x, setX] = useState(String(v));
  const [edit, setEdit] = useState(false);
  useEffect(() => { if (!edit) setX(String(v)); }, [v, edit]);
  const commit = () => {
    setEdit(false);
    let n = Math.round(Number(x));
    if (x.trim() === "" || !Number.isFinite(n)) { setX(String(v)); return; }
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    setX(String(n));
    if (n !== v) set(n);
  };
  return <span className="num"><input type="number" aria-label={name} min={min} max={max} value={x} onFocus={() => setEdit(true)} onChange={(e) => { setEdit(true); setX(e.target.value); }} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setX(String(v)); setEdit(false); } }} />{unit && <em>{unit}</em>}</span>;
}
/** Ô chữ: chỉ lưu khi rời ô / Enter (phím tắt gõ dở không bị đăng ký, chữ không bị mất). */
export function TextIn({ v, onCommit, className, placeholder, label }: { v: string; onCommit(s: string): void; className?: string; placeholder?: string; label?: string }) {
  const rowTitle = useContext(RowTitle);
  const name = label || rowTitle || undefined;
  const [x, setX] = useState(v);
  const [edit, setEdit] = useState(false);
  useEffect(() => { if (!edit) setX(v); }, [v, edit]);
  const commit = () => { setEdit(false); const t = x.trim(); if (t !== v) onCommit(t); };
  return <input className={className} aria-label={name} value={x} placeholder={placeholder} spellCheck={false} onFocus={() => setEdit(true)} onChange={(e) => { setEdit(true); setX(e.target.value); }} onBlur={commit}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setX(v); setEdit(false); } }} />;
}
