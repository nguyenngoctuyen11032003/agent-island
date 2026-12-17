import { useState } from "react";
import type { ProgressChip } from "../../core/ent-types";
import { Icon } from "../icons";
import { chips as chipsApi } from "./client";
import { chipView, limitChips, orderChips } from "./chips-model";
import { useChips } from "./hooks";
import { useTe } from "./i18n";

export type ChipsVariant = "pill" | "full";

export interface ProgressChipsViewProps {
  chips: readonly ProgressChip[];
  /** "pill": nhỏ gọn cho viên thuốc; "full": đầy đủ cho trang chủ. */
  variant?: ChipsVariant;
  /** Tối đa số chip hiện (phần còn lại gộp thành "+N"). Mặc định 2 (pill) / 5 (full). */
  max?: number;
  onDismiss?(id: string): void;
  /** Chỉ dạng "full" hiện nút Mở thư mục. */
  onOpenDir?(id: string): void;
}

/**
 * Chip tải xuống/sao chép (thuần). Không biết tổng → thanh bất định TĨNH (không hoạt ảnh lặp). Danh sách rỗng → không dựng gì.
 * Lưu ý: game ở chế độ toàn màn hình độc quyền (exclusive fullscreen) không vẽ được chip; app dùng âm báo (xem Cài đặt › Giải trí).
 */
export function ProgressChipsView({ chips, variant = "full", max, onDismiss, onOpenDir }: ProgressChipsViewProps) {
  const { lang, t } = useTe();
  if (chips.length === 0) return null;
  const full = variant === "full";
  const { shown, more } = limitChips(orderChips(chips), max ?? (full ? 5 : 2));
  return (
    <div className={`ent-chips ${variant}`} role="group" aria-label={t("chipsTitle")}>
      {shown.map((c) => {
        const v = chipView(c, lang, full ? 34 : 18);
        const label = t(c.kind === "download" ? "chipDownloadAria" : "chipCopyAria", { name: v.name });
        const pctText = v.state === "done" ? t("chipDone") : v.pct === null ? "" : `${Math.round(v.pct)}%`;
        const meta = [v.state === "stalled" ? t("chipStalled") : "", v.rate ?? "", v.size ?? ""].filter(Boolean).join(" · ");
        return (
          <div key={v.id} className={`ent-chip ${variant} ${v.state} ${v.kind}`} role="group" aria-label={label}>
            <div className="ent-chip-top">
              <Icon name={v.kind === "download" ? "download" : "clip"} size={full ? 16 : 14} />
              <span className="ent-chip-n" title={v.name}>{v.shortName}</span>
              {pctText && <span className="ent-chip-p">{pctText}</span>}
              {onOpenDir && full && <button type="button" className="ent-b ent-b-text" aria-label={t("chipOpenDirAria", { name: v.name })} onClick={() => onOpenDir(v.id)}>{t("chipOpenDir")}</button>}
              {onDismiss && <button type="button" className="ent-b ent-b-sq ent-chip-x" aria-label={t("chipDismissAria", { name: v.name })} title={t("chipDismiss")} onClick={() => onDismiss(v.id)}><Icon name="x" size={12} /></button>}
            </div>
            {v.indeterminate
              ? <span className="ent-bar ind" role="progressbar" aria-label={v.name} aria-valuetext={t("chipUnknown")}><i /></span>
              : <span className="ent-bar" role="progressbar" aria-label={v.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v.pct ?? 0)}><i style={{ transform: `scaleX(${Math.min(100, Math.max(0, v.pct ?? 0)) / 100})` }} /></span>}
            {full && meta && <div className="ent-chip-m">{meta}</div>}
          </div>
        );
      })}
      {more > 0 && <span className="ent-chip-more" role="status">{t("chipMore", { n: more })}</span>}
    </div>
  );
}

/** Chip tải xuống/sao chép có dữ liệu thật (chips:state + chips:changed). Đóng là ẩn ngay; main từ chối thì chip trở lại. */
export function ProgressChips({ variant = "full", max }: { variant?: ChipsVariant; max?: number }) {
  const c = useChips();
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const dismiss = (id: string) => {
    setGone((g) => new Set(g).add(id));
    void Promise.resolve().then(() => chipsApi.dismiss(id)).then((ok) => { if (!ok) setGone((g) => { const n = new Set(g); n.delete(id); return n; }); }, () => setGone((g) => { const n = new Set(g); n.delete(id); return n; }));
  };
  const openDir = (id: string) => { void Promise.resolve().then(() => chipsApi.openDir(id)).catch(() => undefined); };
  const list = (c.data ?? []).filter((x) => !gone.has(x.id));
  return <ProgressChipsView chips={list} variant={variant} {...(max !== undefined ? { max } : {})} onDismiss={dismiss} {...(variant === "full" ? { onOpenDir: openDir } : {})} />;
}
