import { Fragment, createElement, forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type MouseEvent as ReactMouseEvent, type ReactNode, type Ref } from "react";
import { Icon, snapSize, strokeFor } from "../icons";
import { keyToNav, moveIndex, typeahead } from "./nav";
import { SEARCH_IDLE, searchStep, type SearchEvent, type SearchState } from "./search";

/**
 * Thành phần dùng chung (M7, Prompt 11.3). Mọi màn hình MỚI/được di chuyển chỉ dùng các thành phần này + token `--ai-*`.
 * Class có tiền tố `ai-` (components.css); không trùng class lõi của island.css/settings.css.
 * Trạng thái nút (11.4): mặc định, rê chuột, nhấn (co 0.96), vô hiệu, đang tải (`loading`), lỗi (`invalid`). Vòng focus 2 px, vùng bấm ≥ 44 px.
 * Mọi chuỗi hiển thị (nhãn nút xóa, nhãn đóng…) nhận qua props: thành phần KHÔNG tự viết chuỗi giao diện.
 */
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

// ---------------------------------------------------------------- icon cục bộ của design (không có trong icons.tsx)
const LOCAL_GLYPHS: Record<string, ReactNode> = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  more: <><circle cx="5.5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="18.5" cy="12" r="1.4" fill="currentColor" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5h.01" /></>,
  error: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>,
};
/** Icon: tên cục bộ (search, more, info, error) hoặc tên trong `icons.tsx`. */
function DIcon({ name, size = 16 }: { name: string; size?: number }) {
  const g = LOCAL_GLYPHS[name];
  if (!g) return <Icon name={name} size={size} />;
  const px = snapSize(size);
  return <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeFor(px)} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" shapeRendering="geometricPrecision">{g}</svg>;
}
const Spin = () => <span className="ai-spin" aria-hidden="true" />;

// ---------------------------------------------------------------- Button
export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  /** Tên icon (icons.tsx hoặc: search, more, info, error). */
  icon?: string;
  /** Đang xử lý: hiện vòng xoay, chặn bấm lại nhưng GIỮ focus (aria-disabled + aria-busy). */
  loading?: boolean;
  /** Lần thao tác trước lỗi: viền đỏ (kèm chữ báo lỗi ở nơi dùng; không chỉ dựa vào màu). */
  invalid?: boolean;
  className?: string;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "secondary", size = "md", icon, loading, invalid, className, children, disabled, type = "button", onClick, ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={`ai-btn ai-btn-${variant} ai-btn-${size}${loading ? " is-loading" : ""}${invalid ? " is-invalid" : ""}${className ? ` ${className}` : ""}`}
      disabled={disabled} aria-disabled={loading || undefined} aria-busy={loading || undefined} data-invalid={invalid || undefined}
      onClick={(e: ReactMouseEvent<HTMLButtonElement>) => { if (loading) { e.preventDefault(); return; } onClick?.(e); }} {...rest}>
      {loading ? <Spin /> : icon && <DIcon name={icon} size={size === "sm" ? 14 : 16} />}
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
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ icon, label, size = 16, active, tone = "neutral", loading, className, disabled, type = "button", onClick, ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={`ai-ibtn ai-tone-${tone}${active ? " is-active" : ""}${loading ? " is-loading" : ""}${className ? ` ${className}` : ""}`}
      aria-label={label} title={label} aria-pressed={active === undefined ? undefined : active} aria-busy={loading || undefined} aria-disabled={loading || undefined} disabled={disabled}
      onClick={(e: ReactMouseEvent<HTMLButtonElement>) => { if (loading) { e.preventDefault(); return; } onClick?.(e); }} {...rest}>
      {loading ? <Spin /> : <DIcon name={icon} size={size} />}
    </button>
  );
});

// ---------------------------------------------------------------- Chip, Toggle, Slider
export function Chip({ tone = "neutral", icon, children, onClick, title, pressed }: { tone?: Tone; icon?: string; children: ReactNode; onClick?: () => void; title?: string; pressed?: boolean }) {
  const cls = `ai-chip ai-tone-${tone}${pressed ? " is-active" : ""}`;
  const body = (<>{icon && <DIcon name={icon} size={12} />}<span className="ai-chip-label">{children}</span></>);
  return onClick ? <button type="button" className={cls} onClick={onClick} title={title} aria-pressed={pressed}>{body}</button> : <span className={cls} title={title}>{body}</span>;
}

/** Công tắc: role=switch, Space/Enter. `label` bắt buộc (nhãn đọc được bởi Narrator). */
export function Toggle({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`ai-toggle${checked ? " is-on" : ""}`} onClick={() => onChange(!checked)}>
      <span className="ai-toggle-knob" aria-hidden="true" />
    </button>
  );
}

/** Thanh trượt: input range chuẩn (bàn phím/Narrator miễn phí), vẽ lại bằng token. */
export function Slider({ value, min, max, step = 1, onChange, label, format, disabled, id }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label: string; format?: (v: number) => string; disabled?: boolean; id?: string }) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <span className="ai-slider">
      <input id={id} type="range" aria-label={label} aria-valuetext={format?.(value)} min={min} max={max} step={step} value={value} disabled={disabled}
        style={{ ["--ai-slider-pct" as string]: `${pct}%` }} onChange={(e) => onChange(Number(e.currentTarget.value))} />
      {format && <span className="ai-slider-val ai-num" aria-hidden="true">{format(value)}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- Card, List
export function Card({ children, tone = "neutral", as: Tag = "div", className, ...rest }: { children: ReactNode; tone?: Tone; as?: "div" | "section" | "article"; className?: string } & Omit<HTMLAttributes<HTMLElement>, "className">) {
  return <Tag className={`ai-card ai-tone-${tone}${className ? ` ${className}` : ""}`} {...rest}>{children}</Tag>;
}

/** Danh sách: tối đa 2 dòng ở thẻ (title + sub), phần còn lại vào chi tiết (11.1). */
export interface ListItemProps { icon?: string; title: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; selected?: boolean; id?: string }
export function List({ children, label }: { children: ReactNode; label: string }) { return <ul className="ai-list" role="list" aria-label={label}>{children}</ul>; }
export function ListItem({ icon, title, sub, trailing, onClick, selected, id }: ListItemProps) {
  const body = (<>
    {icon && <span className="ai-li-icon"><DIcon name={icon} size={18} /></span>}
    <span className="ai-li-main"><span className="ai-li-title">{title}</span>{sub != null && <span className="ai-li-sub">{sub}</span>}</span>
    {trailing != null && <span className="ai-li-trail">{trailing}</span>}
  </>);
  return <li id={id} className={`ai-li${selected ? " is-selected" : ""}`}>{onClick ? <button type="button" className="ai-li-row" onClick={onClick} aria-current={selected || undefined}>{body}</button> : <div className="ai-li-row">{body}</div>}</li>;
}

// ---------------------------------------------------------------- Sheet
const FOCUSABLE = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
/** Tờ trượt (sheet) trong cửa sổ: Esc đóng, giữ focus bên trong (Tab/Shift+Tab xoay vòng), trả focus khi đóng. Không dùng cho hộp thoại hệ thống. */
export function Sheet({ open, title, closeLabel, onClose, children, footer }: { open: boolean; title: string; closeLabel: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<Element | null>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    prev.current = document.activeElement;
    const root = ref.current;
    // Ưu tiên: phần tử đánh dấu data-autofocus → điều khiển đầu tiên trong thân → nút Đóng → chính hộp thoại.
    const target = root?.querySelector<HTMLElement>("[data-autofocus]") ?? root?.querySelector<HTMLElement>(FOCUSABLE.split(", ").map((f) => `.ai-sheet-body ${f}`).join(", ")) ?? root?.querySelector<HTMLElement>(FOCUSABLE) ?? root;
    target?.focus();
    return () => { (prev.current as HTMLElement | null)?.focus?.(); };
  }, [open]);
  if (!open) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    const root = ref.current;
    if (e.key !== "Tab" || !root) return;
    const f = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!f.length) { e.preventDefault(); root.focus(); return; }
    const first = f[0]!, last = f[f.length - 1]!, a = document.activeElement;
    if (!root.contains(a) || a === root) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="ai-sheet-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="ai-sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={onKey}>
        <header className="ai-sheet-head"><h2 id={id} className="ai-sheet-title">{title}</h2><IconButton icon="x" label={closeLabel} onClick={onClose} /></header>
        <div className="ai-sheet-body">{children}</div>
        {footer && <footer className="ai-sheet-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** Tooltip: hiện khi rê chuột HOẶC focus bàn phím; trễ 400 ms; Esc ẩn. CHỈ là gợi ý thị giác: nhãn truy cập phải nằm ở chính điều khiển (IconButton đã có aria-label). */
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

// ---------------------------------------------------------------- Trống / tải / lỗi
/** Ba trạng thái bắt buộc của mọi màn hình (11.6): trống · đang tải (khung xương) · lỗi (nói rõ + cách sửa + Thử lại). */
export function EmptyState({ icon = "sparkle", title, hint, action }: { icon?: string; title: string; hint?: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="ai-state ai-empty" role="status">
      <span className="ai-state-icon"><DIcon name={icon} size={24} /></span>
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
      <span className="ai-state-icon ai-tone-danger"><DIcon name="warn" size={24} /></span>
      <p className="ai-state-title">{title}</p>
      {detail && <p className="ai-state-hint">{detail}</p>}
      {fix && <p className="ai-state-hint ai-state-fix">{fix}</p>}
      {onRetry && <Button variant="secondary" size="sm" icon="history" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  );
}

// ---------------------------------------------------------------- Segmented (radiogroup)
export interface SegmentedOption<T extends string = string> { value: T; label: ReactNode; icon?: string; disabled?: boolean; /** Bắt buộc khi `label` không phải chuỗi (ví dụ chỉ có icon). */ ariaLabel?: string }
export interface SegmentedProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Nhãn của cả nhóm (aria-label). */
  label: string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  disabled?: boolean;
}
/** Nhóm lựa chọn một trong nhiều: role=radiogroup/radio, một điểm dừng Tab (mục đang chọn), mũi tên/Home/End đổi và chọn. */
export function Segmented<T extends string = string>({ options, value, onChange, label, size = "md", fullWidth, disabled }: SegmentedProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const flags = options.map((o) => !!(disabled || o.disabled));
  const sel = options.findIndex((o) => o.value === value);
  const stop = sel >= 0 && !flags[sel] ? sel : moveIndex(flags, -1, "first");
  const onKey = (e: React.KeyboardEvent) => {
    const nav = keyToNav(e.key, "both");
    if (!nav || disabled) return;
    const at = refs.current.findIndex((r) => r === document.activeElement);
    const to = moveIndex(flags, at >= 0 ? at : sel, nav);
    if (to < 0) return;
    e.preventDefault();
    if (options[to]!.value !== value) onChange(options[to]!.value);
    refs.current[to]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} className={`ai-seg ai-seg-${size}${fullWidth ? " is-full" : ""}`} onKeyDown={onKey}>
      {options.map((o, i) => (
        <button key={o.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={i === sel} aria-label={o.ariaLabel} disabled={flags[i]} tabIndex={i === stop ? 0 : -1}
          className={`ai-seg-opt${i === sel ? " is-on" : ""}`} onClick={() => { if (o.value !== value) onChange(o.value); }}>
          {o.icon && <DIcon name={o.icon} size={size === "sm" ? 14 : 16} />}
          {o.label != null && o.label !== "" && <span className="ai-seg-label">{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- SearchField (IME-safe)
export interface SearchFieldProps {
  value: string;
  /** Không được gọi khi đang soạn thảo IME; gọi một lần khi kết thúc soạn thảo. */
  onChange: (v: string) => void;
  /** Nhãn truy cập của ô (aria-label). */
  label: string;
  /** Nhãn nút xóa (truyền từ i18n). */
  clearLabel: string;
  placeholder?: string;
  onSubmit?: (v: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  inputRef?: Ref<HTMLInputElement>;
}
export function SearchField({ value, onChange, label, clearLabel, placeholder, onSubmit, disabled, autoFocus, id, inputRef }: SearchFieldProps) {
  const [draft, setDraft] = useState(value);
  const st = useRef<SearchState>(SEARCH_IDLE);
  const own = useRef<HTMLInputElement | null>(null);
  // Đồng bộ từ ngoài vào (đặt lại bộ lọc…), trừ lúc đang soạn thảo để không phá chữ dở dang.
  useEffect(() => { if (!st.current.composing) setDraft(value); }, [value]);
  const feed = (ev: SearchEvent, shown?: string) => {
    const r = searchStep(st.current, ev);
    st.current = r.state;
    if (shown !== undefined) setDraft(shown);
    if (r.emit !== undefined) onChange(r.emit);
  };
  const setRefs = (el: HTMLInputElement | null) => {
    own.current = el;
    if (typeof inputRef === "function") inputRef(el); else if (inputRef) (inputRef as { current: HTMLInputElement | null }).current = el;
  };
  const clear = () => { feed({ kind: "clear" }, ""); own.current?.focus(); };
  return (
    <div className={`ai-search${disabled ? " is-disabled" : ""}`}>
      <span className="ai-search-icon"><DIcon name="search" size={16} /></span>
      <input ref={setRefs} id={id} type="search" className="ai-search-input" aria-label={label} placeholder={placeholder} value={draft} disabled={disabled} autoFocus={autoFocus} autoComplete="off" spellCheck={false}
        onChange={(e) => feed({ kind: "input", value: e.currentTarget.value, isComposing: (e.nativeEvent as InputEvent).isComposing }, e.currentTarget.value)}
        onCompositionStart={() => feed({ kind: "compositionstart" })}
        onCompositionEnd={(e) => feed({ kind: "compositionend", value: e.currentTarget.value }, e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && draft !== "") { e.preventDefault(); e.stopPropagation(); clear(); }
          else if (e.key === "Enter" && !(e.nativeEvent as KeyboardEvent).isComposing) onSubmit?.(draft);
        }} />
      {draft !== "" && !disabled && <IconButton className="ai-search-clear" icon="x" label={clearLabel} size={14} onClick={clear} />}
    </div>
  );
}

// ---------------------------------------------------------------- SettingRow, Section
export interface SettingRowIds { labelId: string; descId?: string }
export interface SettingRowProps {
  label: string;
  /** Mô tả MỘT dòng, ngắn (chi tiết dài đưa vào Banner hoặc trang trợ giúp). */
  description?: string;
  /** Điều khiển bên phải. Truyền hàm để lấy id nhãn/mô tả cho aria-labelledby/aria-describedby. */
  control: ReactNode | ((ids: SettingRowIds) => ReactNode);
  /** Nếu có, nhãn là `<label for>` trỏ tới điều khiển. */
  controlId?: string;
  disabled?: boolean;
  /** Khối phụ dưới dòng (ví dụ ô nhập rộng, cảnh báo nhỏ). */
  children?: ReactNode;
}
/** Dòng cài đặt kiểu trang Cài đặt: nhãn + mô tả một dòng bên trái, điều khiển bên phải; tự xuống dòng khi hẹp/chữ 200%. */
export function SettingRow({ label, description, control, controlId, disabled, children }: SettingRowProps) {
  const base = useId();
  const labelId = `${base}-l`, descId = description ? `${base}-d` : undefined;
  const Label = controlId ? "label" : "span";
  return (
    <div className={`ai-srow${disabled ? " is-disabled" : ""}`} role="group" aria-labelledby={labelId} aria-describedby={descId}>
      <div className="ai-srow-main">
        <div className="ai-srow-text">
          {createElement(Label, { id: labelId, className: "ai-srow-label", ...(controlId ? { htmlFor: controlId } : {}) }, label)}
          {description && <span id={descId} className="ai-srow-desc">{description}</span>}
        </div>
        <div className="ai-srow-control">{typeof control === "function" ? control({ labelId, descId }) : control}</div>
      </div>
      {children != null && <div className="ai-srow-extra">{children}</div>}
    </div>
  );
}

/** Nhóm cài đặt có tiêu đề. `level` là cấp tiêu đề thật (mặc định h3 vì h1/h2 do trang giữ). */
export function Section({ title, description, actions, level = 3, children }: { title: string; description?: string; actions?: ReactNode; level?: 2 | 3 | 4; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ai-section" aria-labelledby={id}>
      <header className="ai-section-head">
        {createElement(`h${level}`, { id, className: "ai-section-title" }, title)}
        {actions != null && <div className="ai-section-actions">{actions}</div>}
      </header>
      {description && <p className="ai-section-desc">{description}</p>}
      <div className="ai-section-body">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------- Banner
export type BannerTone = "info" | "warning" | "danger";
const BANNER_ICON: Record<BannerTone, string> = { info: "info", warning: "warn", danger: "error" };
export interface BannerProps {
  tone?: BannerTone;
  title?: string;
  children?: ReactNode;
  action?: { label: string; onClick: () => void };
  /** Có thể đóng: truyền nhãn (i18n) và hàm đóng. */
  dismiss?: { label: string; onClick: () => void };
}
/** Dải thông báo trong trang. danger → role=alert (đọc ngay); info/warning → role=status. Luôn có icon + chữ, không chỉ dựa vào màu. */
export function Banner({ tone = "info", title, children, action, dismiss }: BannerProps) {
  return (
    <div className={`ai-banner ai-banner-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <span className="ai-banner-icon"><DIcon name={BANNER_ICON[tone]} size={18} /></span>
      <div className="ai-banner-main">
        {title && <p className="ai-banner-title">{title}</p>}
        {children != null && <div className="ai-banner-text">{children}</div>}
      </div>
      {action && <Button size="sm" variant={tone === "danger" ? "danger" : "secondary"} onClick={action.onClick}>{action.label}</Button>}
      {dismiss && <IconButton icon="x" label={dismiss.label} size={14} onClick={dismiss.onClick} />}
    </div>
  );
}

// ---------------------------------------------------------------- Menu / MoreMenu
export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  onSelect: () => void;
  disabled?: boolean;
  tone?: "danger";
  /** Có giá trị → menuitemcheckbox. */
  checked?: boolean;
  /** Đường kẻ ngăn nhóm phía trên mục này. */
  separatorBefore?: boolean;
}
export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
}
export interface MenuProps {
  items: readonly MenuItem[];
  /** Nhãn truy cập của menu. */
  label: string;
  trigger: (p: MenuTriggerProps) => ReactNode;
  /** Căn mép của menu so với nút. */
  align?: "start" | "end";
  /** Mở sẵn (dùng cho test dựng tĩnh/ảnh chụp). */
  defaultOpen?: boolean;
}
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Menu hành động: nút mở bằng Enter/Space/Mũi tên xuống (lên = mục cuối); trong menu: mũi tên, Home/End, gõ chữ để nhảy,
 * Enter/Space chọn, Esc đóng, Tab đóng; luôn TRẢ focus về nút. Bấm ra ngoài thì đóng. Tự lật lên trên nếu hết chỗ phía dưới.
 */
export function Menu({ items, label, trigger, align = "end", defaultOpen = false }: MenuProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [active, setActive] = useState(() => Math.max(0, moveIndex(items.map((i) => !!i.disabled), -1, "first")));
  const [up, setUp] = useState(false);
  const id = useId();
  const trigRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const buf = useRef({ text: "", at: 0 });
  const flags = items.map((i) => !!i.disabled);
  const close = (restore = true) => { setOpen(false); setUp(false); if (restore) trigRef.current?.focus(); };
  const openAt = (k: "first" | "last") => { setActive(Math.max(0, moveIndex(flags, -1, k))); setOpen(true); };

  useEffect(() => { if (open) (itemRefs.current[active] ?? listRef.current)?.focus(); }, [open, active]);
  useIsoLayoutEffect(() => {
    if (!open || !listRef.current || !trigRef.current) return;
    const r = listRef.current.getBoundingClientRect(), t = trigRef.current.getBoundingClientRect();
    if (r.bottom > window.innerHeight && t.top - r.height > 0) setUp(true);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) close(false); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  const onTriggerKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); openAt("first"); }
    else if (e.key === "ArrowUp") { e.preventDefault(); openAt("last"); }
  };
  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Tab") { close(); return; }
    const nav = keyToNav(e.key, "vertical");
    if (nav) { e.preventDefault(); setActive((a) => Math.max(0, moveIndex(flags, a, nav))); return; }
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      buf.current = { text: (now - buf.current.at > 600 ? "" : buf.current.text) + e.key, at: now };
      const to = typeahead(items.map((i) => i.label), flags, active, buf.current.text);
      if (to >= 0) { e.preventDefault(); setActive(to); }
    }
  };
  const choose = (it: MenuItem) => { if (it.disabled) return; close(); it.onSelect(); };

  return (
    <span className="ai-menu-wrap" ref={wrapRef}>
      {trigger({ ref: trigRef, onClick: () => { if (open) close(); else openAt("first"); }, onKeyDown: onTriggerKey, "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": open ? id : undefined })}
      {open && (
        <div ref={listRef} id={id} role="menu" aria-label={label} aria-orientation="vertical" tabIndex={-1} className={`ai-menu is-${align}${up ? " is-up" : ""}`} onKeyDown={onListKey}>
          {items.map((it, i) => (
            <Fragment key={it.id}>
              {it.separatorBefore && i > 0 && <div role="separator" className="ai-menu-sep" />}
              <button ref={(el) => { itemRefs.current[i] = el; }} type="button" role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.checked}
                disabled={it.disabled} tabIndex={i === active ? 0 : -1} className={`ai-menu-item${it.tone === "danger" ? " ai-tone-danger" : ""}`}
                onMouseMove={() => { if (!it.disabled && i !== active) setActive(i); }} onClick={() => choose(it)}>
                <span className="ai-menu-ic">{it.checked ? <DIcon name="tick" size={14} /> : it.icon ? <DIcon name={it.icon} size={14} /> : null}</span>
                <span className="ai-menu-label">{it.label}</span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </span>
  );
}

/** Menu "…" cho hành động phụ. `label` vừa là aria-label/tooltip của nút vừa là nhãn menu (ví dụ "Thêm hành động"). */
export function MoreMenu({ items, label, align = "end", icon = "more", defaultOpen }: { items: readonly MenuItem[]; label: string; align?: "start" | "end"; icon?: string; defaultOpen?: boolean }) {
  return <Menu items={items} label={label} align={align} defaultOpen={defaultOpen} trigger={(p) => <IconButton {...p} icon={icon} label={label} />} />;
}
