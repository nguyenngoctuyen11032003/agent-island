import type { AftercareCard } from "../../core/profile-types";
import { Icon } from "../icons";
import { useTp } from "./i18n";
import { aftercareText, visibleAftercare } from "./model";
import { useAftercare, type LoadStatus } from "./useProfile";

export interface AftercareCardsProps {
  cards: readonly AftercareCard[];
  status?: LoadStatus;
  /** Số thẻ tối đa hiện cùng lúc (mặc định 3, mới nhất trước). */
  max?: number;
  onOpenInbox(): void;
  onDismiss(id: string): void;
  onRetry?(): void;
}

/**
 * Danh sách thẻ tóm tắt sau hồ sơ: "Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng" + [Xem hộp thư] [Bỏ qua].
 * Thuần (nhận thẻ qua props). Không có thẻ → không dựng gì (island không thêm ô trống); lỗi tải → một dòng có nút Thử lại.
 */
export function AftercareCards({ cards, status = "ready", max = 3, onOpenInbox, onDismiss, onRetry }: AftercareCardsProps) {
  const { t } = useTp();
  if (status === "loading") return null;
  if (status === "error" && cards.length === 0) {
    return (
      <p className="prf-ac-note" role="alert">
        <Icon name="warn" size={12} /><span>{t("ac_error")}</span>
        {onRetry && <button type="button" className="prf-b" onClick={onRetry}>{t("retry")}</button>}
      </p>
    );
  }
  const list = visibleAftercare(cards, max);
  if (list.length === 0) return null;
  return (
    <section className="prf-ac" aria-label={t("ac_title")}>
      <ul className="prf-ac-list">
        {list.map((c) => {
          const line = aftercareText(c, t);
          return (
            <li key={c.id} className="prf-ac-card">
              <Icon name="history" size={14} />
              <p className="prf-ac-tx">{line}</p>
              <span className="prf-ac-acts">
                <button type="button" className="prf-b ok" onClick={onOpenInbox}>{t("ac_open")}</button>
                <button type="button" className="prf-b" aria-label={t("ac_dismissAria", { line })} onClick={() => onDismiss(c.id)}>{t("ac_dismiss")}</button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Bản nối sẵn: tự đọc profile:aftercare + theo dõi "profile:changed"; bỏ qua lạc quan. */
export function AftercareSection({ onOpenInbox, max, className }: { onOpenInbox(): void; max?: number; className?: string }) {
  const a = useAftercare();
  const body = <AftercareCards cards={a.cards} status={a.status} max={max} onOpenInbox={onOpenInbox} onDismiss={(id) => void a.dismiss(id)} onRetry={a.reload} />;
  return className ? <div className={className}>{body}</div> : body;
}
