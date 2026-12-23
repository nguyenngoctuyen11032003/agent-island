import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { slug } from "./settings-ui-search";
import { commitNumber } from "./settings-model";
import { isRealKey } from "./i18n/ime";

/* Khối giao diện dùng chung cho trang Cài đặt (tách từ Settings.tsx ở Phase 0 để các tab tính năng dùng lại, không đổi hành vi). */

export function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return <section className="grp">{title && <h3>{title}</h3>}<div className="card-box">{children}</div></section>;
}
/** Tên của hàng hiện tại: công tắc / ô nhập trong hàng dùng làm nhãn cho trình đọc màn hình. */
const RowTitle = createContext("");
/** Tên hàng đang chứa điều khiển (ô ghi phím tắt… dùng làm nhãn truy cập). */
export const useRowTitle = () => useContext(RowTitle);
/** Xóa tên hàng cho các điều khiển lồng trong một hàng nhưng có nhãn riêng (ví dụ từng công tắc trong danh sách tab). */
export function RowTitleReset({ children }: { children: React.ReactNode }) { return <RowTitle.Provider value="">{children}</RowTitle.Provider>; }
/**
 * note: hàng chỉ có một dòng ghi chú (không phải tên cài đặt) → chữ thường, màu phụ.
 * def: dòng "Mặc định: …" đã định dạng sẵn, chỉ truyền khi giá trị đang khác mặc định. kw: từ khóa tìm kiếm phụ, ngăn bằng "|" (vi + en).
 */
export function Row({ title, desc, children, stack, tip, icon, note, def, kw: _kw, off }: { off?: string; title: string; desc?: React.ReactNode; children?: React.ReactNode; stack?: boolean; tip?: string; icon?: React.ReactNode; note?: boolean; def?: string; kw?: string }) {
  // Row KHÔNG dùng hook: test của các vùng khác gọi Row như hàm thường để đọc cây phần tử.
  return (
    <RowTitle.Provider value={title}>
    <div className={["srow", stack && "stack", note && "note", off && "off"].filter(Boolean).join(" ")} title={tip} data-sid={note ? undefined : slug(title)} tabIndex={note ? undefined : -1}>
      {icon}
      <div className="stx"><div className="st">{title}</div>{desc && <div className="sd">{desc}</div>}{off && <div className="sd soff">{off}</div>}{def && <div className="sdef">{def}</div>}</div>
      {children && <div className={stack ? "sfull" : "sc"}>{children}</div>}
    </div>
    </RowTitle.Provider>
  );
}
/**
 * Phần thu gọn: tùy chọn của một tính năng, mục kỹ thuật. Nội dung chỉ được gắn khi mở (không thăm dò/nạp gì khi đang đóng).
 * `id` là mốc cuộn (liên kết cũ, tìm kiếm); `head` = hàng đứng trên (nút mở nằm trong `head`) — không có thì tự vẽ nút tiêu đề.
 */
export function Fold({ id, title, open, onToggle, head, children }: { id: string; title: string; open: boolean; onToggle(): void; head?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="fold" data-sec={id} data-label="">
      {head ?? (
        <button type="button" className="fold-h" aria-expanded={open} onClick={onToggle}><Icon name="chev" size={14} /><span>{title}</span></button>
      )}
      {open && <div className="fold-b" role="group" aria-label={title}>{children}</div>}
    </div>
  );
}
/** Dấu "đã bật/đã cài": icon vẽ (không ký tự đặc biệt) + chữ; màu theo ngữ nghĩa thành công. */
export function Ok({ children }: { children: React.ReactNode }) {
  return <span className="ok"><Icon name="tick" size={12} />{children}</span>;
}
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange(v: boolean): void; label: string; disabled?: boolean }) {
  const rowTitle = useContext(RowTitle);
  return <button type="button" className={`tg ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={rowTitle || label} disabled={disabled} onClick={() => onChange(!on)} />;
}
/** Cú bấm xác nhận có được nhận không: bỏ bấm đúp (`detail` > 1) và cú bấm ngay sau khi nút đổi nhãn. */
export const acceptConfirm = (armedAt: number, now: number, detail = 0): boolean => detail <= 1 && now - armedAt >= 400;
/** Đóng cửa sổ khi ô còn focus / còn hẹn lưu: blur và cleanup của effect không chạy, nên lưu nốt ở `beforeunload`. */
export function useFlushOnUnload(flush: () => void) {
  const ref = useRef(flush);
  ref.current = flush;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const on = () => ref.current();
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, []);
}
/**
 * Nút cho hành động khó hoàn tác (gỡ, xóa, thoát): bấm lần đầu đổi nhãn thành câu xác nhận, bấm lần hai mới chạy.
 * Tự trở lại sau 4 giây hoặc khi rời nút; đang chạy thì khóa để không bấm đúp.
 */
/** `name`: tên đọc màn hình khi nhãn ngắn lặp lại ở nhiều hàng ("Xóa: câu nào"); câu hỏi lại cũng kèm đuôi đó. */
export function ConfirmButton({ label, confirm, onConfirm, className = "danger", disabled, name }: { label: string; confirm: string; onConfirm(): unknown; className?: string; disabled?: boolean; name?: string }) {
  const [arm, setArm] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const armedAt = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { if (!arm) return; const id = setTimeout(() => setArm(false), 4000); return () => clearTimeout(id); }, [arm]);
  const click = async (detail?: number) => {
    if (!arm) { armedAt.current = Date.now(); setArm(true); return; }
    if (!acceptConfirm(armedAt.current, Date.now(), detail)) return;
    setArm(false); setBusy(true);
    try { await onConfirm(); } finally { if (live.current) setBusy(false); }
  };
  return <button type="button" className={`${className}${arm ? " armed" : ""}`} disabled={disabled || busy} aria-busy={busy || undefined} aria-label={name ? `${arm ? confirm : label}: ${name}` : undefined} onClick={(e) => void click(e?.detail)} onBlur={() => setArm(false)}>{arm ? confirm : label}</button>;
}
/** Thanh tiến độ cho việc chạy lâu (tải model…): bề rộng cố định nên hàng không nhảy khi số % đổi. */
export function Progress({ pct, label }: { pct: number; label: string }) {
  const p = Math.max(0, Math.min(100, Math.round(pct) || 0));
  return (
    <div className="prog" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
      <span className="prog-t"><span className="prog-l">{label}</span><b>{p}%</b></span>
      <span className="prog-bar"><i style={{ transform: `scaleX(${p / 100})` }} /></span>
    </div>
  );
}
/** Thanh trượt: kéo thì xem trước ngay (local), thả tay mới lưu (không ghi file liên tục). */
export function Slider({ v, min, max, step, unit, label, onCommit, onPreview }: { v: number; min: number; max: number; step?: number; unit: string; label: string; onCommit(n: number): void; onPreview?(n: number): void }) {
  const rowTitle = useContext(RowTitle);
  const [x, setX] = useState(v);
  const [drag, setDrag] = useState(false);
  useEffect(() => { if (!drag) setX(v); }, [v, drag]);
  const commit = () => { setDrag(false); if (x !== v) onCommit(x); };
  return (
    <span className="sl">
      <input type="range" min={min} max={max} step={step} value={x} aria-label={rowTitle || label} aria-valuetext={`${x}${unit}`} style={{ ["--p" as string]: `${((x - min) / (max - min)) * 100}%` }}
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
    const r = commitNumber(x, v, min, max);
    setX(r.text);
    if (r.save !== undefined) set(r.save);
  };
  useFlushOnUnload(() => { if (edit) commit(); });
  return <span className="num"><input type="number" aria-label={name} min={min} max={max} value={x} onFocus={() => setEdit(true)} onChange={(e) => { setEdit(true); setX(e.target.value); }} onBlur={commit} onKeyDown={(e) => { if (isRealKey(e)) e.currentTarget.blur(); if (isRealKey(e, "Escape")) { setX(String(v)); setEdit(false); } }} />{unit && <em>{unit}</em>}</span>;
}
/** Ô chữ: chỉ lưu khi rời ô / Enter (phím tắt gõ dở không bị đăng ký, chữ không bị mất). */
export function TextIn({ v, onCommit, className, placeholder, label }: { v: string; onCommit(s: string): void; className?: string; placeholder?: string; label?: string }) {
  const rowTitle = useContext(RowTitle);
  const name = label || rowTitle || undefined;
  const [x, setX] = useState(v);
  const [edit, setEdit] = useState(false);
  useEffect(() => { if (!edit) setX(v); }, [v, edit]);
  const commit = () => { setEdit(false); const t = x.trim(); if (t !== v) onCommit(t); };
  useFlushOnUnload(() => { if (edit) commit(); });
  return <input className={className} aria-label={name} value={x} placeholder={placeholder} spellCheck={false} onFocus={() => setEdit(true)} onChange={(e) => { setEdit(true); setX(e.target.value); }} onBlur={commit}
    onKeyDown={(e) => { if (isRealKey(e)) e.currentTarget.blur(); if (isRealKey(e, "Escape")) { setX(v); setEdit(false); } }} />;
}
