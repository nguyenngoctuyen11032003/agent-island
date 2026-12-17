import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { Icon } from "../icons";

/**
 * Thành phần dùng chung (M7, Prompt 11.3). Mọi màn hình MỚI/được di chuyển chỉ dùng các thành phần này + token `--ai-*`.
 * Class có tiền tố `ai-` (components.css); không trùng class lõi của island.css/settings.css.
 * Trạng thái nút (11.4): mặc định, rê chuột, nhấn (co 0.96), vô hiệu, đang tải (`loading`), lỗi (`invalid`).
 */
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  /** Tên icon trong `icons.tsx` (PATHS). */
  icon?: string;
  loading?: boolean;
  invalid?: boolean;
  className?: string;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "secondary", size = "md", icon, loading, invalid, className, children, disabled, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={`ai-btn ai-btn-${variant} ai-btn-${size}${loading ? " is-loading" : ""}${invalid ? " is-invalid" : ""}${className ? ` ${className}` : ""}`}
      disabled={disabled || loading} aria-busy={loading || undefined} aria-invalid={invalid || undefined} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 14 : 16} />}
      {children != null && <span className="ai-btn-label">{children}</span>}
    </button>
  );
});

/** Nút chỉ có icon: BẮT BUỘC `label` (dùng cho aria-label và tooltip). Vùng bấm ≥ 44 px dù icon nhỏ. */
export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "aria-label" | "title"> {
  icon: string;
  label: string;
  size?: number;
  active?: boolean;
  tone?: Tone;
  loading?: boolean;
  className?: string;
}
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ icon, label, size = 16, active, tone = "neutral", loading, className, disabled, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={`ai-ibtn ai-tone-${tone}${active ? " is-active" : ""}${loading ? " is-loading" : ""}${className ? ` ${className}` : ""}`}
      aria-label={label} title={label} aria-pressed={active === undefined ? undefined : active} aria-busy={loading || undefined} disabled={disabled || loading} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
});

export function Chip({ tone = "neutral", icon, children, onClick, title }: { tone?: Tone; icon?: string; children: ReactNode; onClick?: () => void; title?: string }) {
  const cls = `ai-chip ai-tone-${tone}`;
  const body = (<>{icon && <Icon name={icon} size={12} />}<span className="ai-chip-label">{children}</span></>);
  return onClick ? <button type="button" className={cls} onClick={onClick} title={title}>{body}</button> : <span className={cls} title={title}>{body}</span>;
}

/** Công tắc: role=switch, Space/Enter. `label` bắt buộc (nhãn đọc được bởi Narrator). */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`ai-toggle${checked ? " is-on" : ""}`} onClick={() => onChange(!checked)}>
      <span className="ai-toggle-knob" aria-hidden="true" />
    </button>
  );
}

/** Thanh trượt: input range chuẩn (bàn phím/Narrator miễn phí), vẽ lại bằng token. */
export function Slider({ value, min, max, step = 1, onChange, label, format, disabled }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; format?: (v: number) => string; disabled?: boolean }) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <span className="ai-slider">
      <input type="range" aria-label={label} aria-valuetext={format?.(value)} min={min} max={max} step={step} value={value} disabled={disabled}
        style={{ ["--ai-slider-pct" as string]: `${pct}%` }} onChange={(e) => onChange(Number(e.currentTarget.value))} />
      {format && <span className="ai-slider-val ai-num" aria-hidden="true">{format(value)}</span>}
    </span>
  );
}

export function Card({ children, tone = "neutral", as: Tag = "div", className, ...rest }: { children: ReactNode; tone?: Tone; as?: "div" | "section" | "article"; className?: string } & Omit<HTMLAttributes<HTMLElement>, "className">) {
  return <Tag className={`ai-card ai-tone-${tone}${className ? ` ${className}` : ""}`} {...rest}>{children}</Tag>;
}

/** Danh sách: tối đa 2 dòng ở thẻ (title + sub), phần còn lại vào chi tiết (11.1). */
export interface ListItemProps { icon?: string; title: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; selected?: boolean; id?: string }
export function List({ children, label }: { children: ReactNode; label: string }) { return <ul className="ai-list" role="list" aria-label={label}>{children}</ul>; }
export function ListItem({ icon, title, sub, trailing, onClick, selected }: ListItemProps) {
  const body = (<>
    {icon && <span className="ai-li-icon"><Icon name={icon} size={18} /></span>}
    <span className="ai-li-main"><span className="ai-li-title">{title}</span>{sub != null && <span className="ai-li-sub">{sub}</span>}</span>
    {trailing != null && <span className="ai-li-trail">{trailing}</span>}
  </>);
  return <li className={`ai-li${selected ? " is-selected" : ""}`}>{onClick ? <button type="button" className="ai-li-row" onClick={onClick} aria-current={selected || undefined}>{body}</button> : <div className="ai-li-row">{body}</div>}</li>;
}

/** Tờ trượt (sheet) trong cửa sổ: Esc đóng, giữ focus bên trong, trả focus khi đóng. Không dùng cho hộp thoại hệ thống. */
export function Sheet({ open, title, closeLabel, onClose, children, footer }: { open: boolean; title: string; closeLabel: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<Element | null>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    prev.current = document.activeElement;
    ref.current?.querySelector<HTMLElement>("[data-autofocus], button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")?.focus();
    return () => { (prev.current as HTMLElement | null)?.focus?.(); };
  }, [open]);
  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab" || !ref.current) return;
    const f = [...ref.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])")];
    if (!f.length) return;
    const first = f[0]!, last = f[f.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="ai-sheet-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="ai-sheet" role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKey}>
        <header className="ai-sheet-head"><h2 id={id} className="ai-sheet-title">{title}</h2><IconButton icon="x" label={closeLabel} onClick={onClose} /></header>
        <div className="ai-sheet-body">{children}</div>
        {footer && <footer className="ai-sheet-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** Tooltip: hiện khi rê chuột HOẶC focus bàn phím; trễ 400 ms; Esc ẩn. Trả về trẻ em kèm aria-describedby. */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  const [show, setShow] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  const on = () => { clearTimeout(t.current); t.current = setTimeout(() => setShow(true), 400); };
  const off = () => { clearTimeout(t.current); setShow(false); };
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <span className="ai-tip" onMouseEnter={on} onMouseLeave={off} onFocus={on} onBlur={off} onKeyDown={(e) => { if (e.key === "Escape") off(); }} aria-describedby={show ? id : undefined}>
      {children}
      {show && <span role="tooltip" id={id} className="ai-tip-bubble">{text}</span>}
    </span>
  );
}

/** Ba trạng thái bắt buộc của mọi màn hình (11.6): trống · đang tải (khung xương) · lỗi (nói rõ + cách sửa + Thử lại). */
export function EmptyState({ icon = "sparkle", title, hint, action }: { icon?: string; title: string; hint?: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="ai-state ai-empty" role="status">
      <span className="ai-state-icon"><Icon name={icon} size={24} /></span>
      <p className="ai-state-title">{title}</p>
      {hint && <p className="ai-state-hint">{hint}</p>}
      {action && <Button variant="primary" size="sm" onClick={action.onClick}>{action.label}</Button>}
    </div>
  );
}
/** Khung xương: `rows` dòng; KHÔNG spinner chung chung. Hoạt ảnh nhấp nháy chỉ opacity, tắt khi giảm chuyển động. */
export function Skeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div className="ai-state ai-skel" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="ai-skel-row" style={{ ["--ai-skel-w" as string]: `${90 - ((i * 17) % 40)}%` }} />)}
    </div>
  );
}
export function ErrorState({ title, detail, fix, retryLabel, onRetry }: { title: string; detail?: string; fix?: string; retryLabel: string; onRetry?: () => void }) {
  return (
    <div className="ai-state ai-error" role="alert">
      <span className="ai-state-icon ai-tone-danger"><Icon name="warn" size={24} /></span>
      <p className="ai-state-title">{title}</p>
      {detail && <p className="ai-state-hint">{detail}</p>}
      {fix && <p className="ai-state-hint ai-state-fix">{fix}</p>}
      {onRetry && <Button variant="secondary" size="sm" icon="history" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}
