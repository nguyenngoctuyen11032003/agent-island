import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "../design";
import { Icon } from "../icons";
import type { CallState } from "./call";
import type { StepCtx } from "./ctx";
import type { TryOutcome } from "./onbApi";
import type { OnbKey } from "./i18n";
import { useCall } from "./useCall";

/** Nút chạy một lệnh: đang tải → khóa + aria-busy; xong thì trả focus về nút để người dùng bàn phím không bị mất chỗ. */
export function ActionButton({ state, onClick, children, busyLabel, icon, variant = "secondary", size = "sm" }: {
  state: CallState<unknown>; onClick: () => void; children: ReactNode; busyLabel?: string; icon?: string; variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md";
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const want = useRef(false);
  const loading = state.status === "loading";
  useEffect(() => {
    if (!loading && want.current) { want.current = false; ref.current?.focus(); }
  }, [loading]);
  return (
    <Button ref={ref} variant={variant} size={size} icon={icon} loading={loading} invalid={state.status === "error"} onClick={() => { want.current = true; onClick(); }}>
      {loading && busyLabel ? busyLabel : children}
    </Button>
  );
}

/** Dòng kết quả của một lệnh: lỗi (role=alert, kèm icon + chữ, không chỉ màu) hoặc thành công (role=status). Trống/đang tải: không vẽ gì. */
export function CallStatus({ state, okText }: { state: CallState<unknown>; okText?: string }) {
  if (state.status === "error") return <p className="ob-msg ob-msg-err" role="alert"><Icon name="warn" size={14} /><span>{state.message}</span></p>;
  if (state.status === "ok" && okText) return <p className="ob-msg ob-msg-ok" role="status"><Icon name="tick" size={14} /><span>{okText}</span></p>;
  return null;
}

/**
 * "Thử ngay": ba trạng thái (đang gửi / lỗi rõ ràng / đã gửi). `fn` ném lỗi khi thất bại.
 * Nếu `fn` trả `{ hiddenBy }` (island đang ẩn mục thử vì hồ sơ ngữ cảnh) thì nói đúng sự thật thay vì "Đã gửi" và KHÔNG tính là đã thử.
 */
export function TryButton({ ctx, fn, onOk, label, okText }: { ctx: StepCtx; fn: () => Promise<TryOutcome | void>; onOk?: () => void; label?: string; okText?: string }) {
  const { t } = ctx;
  const call = useCall(fn, { fallback: t("tryErr"), unavailable: t("tryUnavailable") });
  const go = () => { void call.run().then((r) => { if (r.ok && !r.value?.hiddenBy) onOk?.(); }); };
  const hiddenBy = call.state.status === "ok" ? call.state.value?.hiddenBy : undefined;
  return (
    <div className="ob-try">
      <ActionButton state={call.state} onClick={go} busyLabel={t("trying")} icon="play">{label ?? t("tryNow")}</ActionButton>
      {hiddenBy !== undefined
        ? <p className="ob-msg ob-msg-warn" role="status"><Icon name="warn" size={14} /><span>{t("tryHidden", { profile: hiddenBy })}</span></p>
        : <CallStatus state={call.state} okText={okText ?? t("tryOk")} />}
    </div>
  );
}

/** "Sẽ đọc gì · Lưu ở đâu" (16.2): mỗi kết nối phải nói rõ hai điều này. */
export function InfoBlock({ ctx, reads, stores, note }: { ctx: StepCtx; reads: string; stores: string; note?: string }) {
  const { t } = ctx;
  return (
    <dl className="ob-info">
      <div><dt>{t("reads")}</dt><dd>{reads}</dd></div>
      <div><dt>{t("stores")}</dt><dd>{stores}</dd></div>
      {note && <p className="ob-note">{note}</p>}
    </dl>
  );
}

/**
 * Nhóm chọn một (radiogroup): mũi tên/Home/End chuyển lựa chọn, chỉ một nút nằm trong thứ tự Tab (roving tabindex).
 * Dấu chọn có icon tick (không chỉ dựa vào màu).
 */
export function ChoiceGroup<V extends string | number>({ label, value, options, onChange }: {
  label: string; value: V; options: ReadonlyArray<{ value: V; label: string }>; onChange: (v: V) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const move = (to: number) => {
    const n = (to + options.length) % options.length;
    const o = options[n];
    if (!o) return;
    onChange(o.value);
    refs.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") { e.preventDefault(); move(idx + 1); }
    else if (k === "ArrowLeft" || k === "ArrowUp") { e.preventDefault(); move(idx - 1); }
    else if (k === "Home") { e.preventDefault(); move(0); }
    else if (k === "End") { e.preventDefault(); move(options.length - 1); }
  };
  return (
    <div className="ob-choices" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={String(o.value)} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
            className={`ob-choice${on ? " is-on" : ""}`} onClick={() => onChange(o.value)}>
            {on && <Icon name="tick" size={14} />}<span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const STEP_NAME_KEY: readonly OnbKey[] = ["stepWelcome", "stepRole", "stepConnect", "stepFeel", "stepTry", "stepDone"];
