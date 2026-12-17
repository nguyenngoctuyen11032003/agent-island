import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { describeColor, quickPalette, type PickedColor } from "../../core/quick-color";
import { Button } from "../design";
import type { QuickApi } from "./api";
import { useTq, type Tq } from "./i18n";
import { eyeDropperOutcome, hasEyeDropper } from "./model";

export type PickStatus = "idle" | "picking" | "unsupported" | "cancelled" | "failed";

export interface ColorPickerViewProps {
  t: Tq;
  status: PickStatus;
  color: PickedColor | null;
  /** Đã chép hex vào clipboard (true), chép lỗi (false), chưa chép (null). */
  copied: boolean | null;
  recent: string[];
  palette: string[];
  onPick(): void;
  onSwatch(hex: string): void;
}

function Swatch({ t, hex, onSwatch }: { t: Tq; hex: string; onSwatch(hex: string): void }) {
  return <button type="button" className="qkt-swatch" style={{ background: hex }} aria-label={t("swatch", { hex })} title={hex} onClick={() => onSwatch(hex)} />;
}

/** Chọn màu: thuần hiển thị (props → HTML), test được bằng renderToStaticMarkup. */
export function ColorPickerView({ t, status, color, copied, recent, palette, onPick, onSwatch }: ColorPickerViewProps) {
  const msg = status === "picking" ? t("picking") : status === "unsupported" ? t("pickUnsupported") : status === "cancelled" ? t("pickCancelled") : status === "failed" ? t("pickFocusHint")
    : color && copied === true ? t("pickCopied", { hex: color.hex }) : color && copied === false ? t("pickNotCopied", { hex: color.hex }) : "";
  return (
    <div className="qkt-color">
      <Button variant="primary" size="sm" icon="palette" onClick={onPick} loading={status === "picking"} disabled={status === "unsupported"}>{t("pick")}</Button>
      <p className="qkt-status" role="status" aria-live="polite">{msg}</p>
      {color && (
        <dl className="qkt-values">
          <div className="qkt-value"><dt>{t("colorHex")}</dt><dd><span className="qkt-chip-color" style={{ background: color.hex }} aria-hidden="true" /><code>{color.hex}</code></dd></div>
          <div className="qkt-value"><dt>{t("colorRgb")}</dt><dd><code>{color.rgb}</code></dd></div>
          <div className="qkt-value"><dt>{t("colorHsl")}</dt><dd><code>{color.hsl}</code></dd></div>
        </dl>
      )}
      <section className="qkt-sub" aria-label={t("recent")}>
        <h4 className="qkt-sub-title">{t("recent")}</h4>
        {recent.length ? <div className="qkt-swatches">{recent.map((h) => <Swatch key={h} t={t} hex={h} onSwatch={onSwatch} />)}</div> : <p className="qkt-note">{t("recentNone")}</p>}
      </section>
      <section className="qkt-sub" aria-label={t("palette")}>
        <h4 className="qkt-sub-title">{t("palette")}</h4>
        <div className="qkt-swatches">{palette.map((h) => <Swatch key={h} t={t} hex={h} onSwatch={onSwatch} />)}</div>
      </section>
      <p className="qkt-note">{t("colorNote")}</p>
    </div>
  );
}

/** Chế độ "tập trung vào island" của M7 (kênh input:focusIsland/releaseFocus). Thiếu cầu → bỏ qua. */
export interface FocusBridge { enter(): Promise<unknown>; leave(): Promise<unknown> }
export function defaultFocus(): FocusBridge {
  const inv = (name: string) => () => {
    const b = (globalThis as unknown as { window?: { island?: { input?: { invoke?: (n: string) => Promise<unknown> } } } }).window?.island?.input;
    return typeof b?.invoke === "function" ? b.invoke(name) : Promise.resolve(null);
  };
  return { enter: inv("focusIsland"), leave: inv("releaseFocus") };
}
/** EyeDropper bị Chromium hủy NGAY nếu cửa sổ không có focus (island mặc định không nhận focus): lỗi hủy sớm hơn mức này = lỗi focus, không phải người dùng bấm Esc. */
export const EYE_INSTANT_CANCEL_MS = 300;

export type EyeResult = { kind: "picked"; hex: string } | { kind: "cancelled" } | { kind: "failed" };

/**
 * Bật chế độ focus của island, mở EyeDropper, LUÔN trả focus. Hủy sớm hơn EYE_INSTANT_CANCEL_MS = lỗi focus ("failed").
 * Hàm thuần theo phụ thuộc truyền vào nên test được không cần trình duyệt.
 */
export async function runEyeDropper(open: () => Promise<{ sRGBHex: string }>, focus: FocusBridge, now: () => number = Date.now): Promise<EyeResult> {
  await focus.enter().catch(() => undefined);
  const t0 = now();
  try {
    const r = await open();
    return { kind: "picked", hex: r.sRGBHex };
  } catch (e) {
    return eyeDropperOutcome(e) === "cancelled" && now() - t0 >= EYE_INSTANT_CANCEL_MS ? { kind: "cancelled" } : { kind: "failed" };
  } finally { await focus.leave().catch(() => undefined); }
}

const nativeOpen = () => new (globalThis.window as unknown as { EyeDropper: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper().open();

/** Chọn màu từ màn hình bằng EyeDropper của Chromium. Chỉ chạy khi người dùng bấm. */
export function ColorPicker({ api, openEyeDropper, focus, now }: { api: QuickApi; /** Tiêm để test; mặc định dùng window.EyeDropper. */ openEyeDropper?: () => Promise<{ sRGBHex: string }>; focus?: FocusBridge; now?: () => number }) {
  const { t } = useTq();
  const [status, setStatus] = useState<PickStatus>(() => (openEyeDropper || hasEyeDropper(globalThis.window) ? "idle" : "unsupported"));
  const [color, setColor] = useState<PickedColor | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const alive = useRef(true);
  const palette = useMemo(() => quickPalette(), []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { api.pickColor().then((r) => { if (alive.current && r.ok) setRecent(r.recent); }).catch(() => {}); }, [api]);

  const record = useCallback(async (hex: string) => {
    const c = describeColor(hex);
    if (!c) return;
    setColor(c);
    try {
      const r = await api.pickColor(c.hex);
      if (!alive.current) return;
      setCopied(r.ok ? r.copied === true : false);
      if (r.ok) setRecent(r.recent);
    } catch { if (alive.current) setCopied(false); }
  }, [api]);

  const onPick = useCallback(async () => {
    setStatus("picking");
    const r = await runEyeDropper(openEyeDropper ?? nativeOpen, focus ?? defaultFocus(), now);
    if (!alive.current) return;
    if (r.kind === "picked") { setStatus("idle"); await record(r.hex); } else setStatus(r.kind);
  }, [openEyeDropper, focus, now, record]);

  return <ColorPickerView t={t} status={status} color={color} copied={copied} recent={recent} palette={palette} onPick={() => void onPick()} onSwatch={(h) => void record(h)} />;
}
export default ColorPicker;
