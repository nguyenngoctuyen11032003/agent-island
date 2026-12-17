import { Icon } from "../icons";
import { useTp } from "./i18n";

/** Dòng đếm "N tin chờ trong hộp thư" cho trạng thái edge-reveal (phim): không tự bung, chỉ báo số tin đang bị ẩn. 0 tin → không dựng. */
export function ProfileHiddenChip({ count, onOpen, className }: { count: number; onOpen?(): void; className?: string }) {
  const { t } = useTp();
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return null;
  const text = t("hiddenChip", { n });
  const cls = `prf-chip prf-hidden${className ? ` ${className}` : ""}`;
  if (!onOpen) return <span className={cls} role="status">{text}</span>;
  return (
    <button type="button" className={cls} aria-label={t("hiddenChipOpen", { n })} title={t("hiddenChipOpen", { n })} onClick={onOpen}>
      <Icon name="shelf" size={12} />
      <span className="prf-chip-tx">{text}</span>
    </button>
  );
}

export interface AgentPermissionChipProps {
  agent: string;
  tool: string;
  /** Lệnh nguy hiểm: chip KHÔNG cho duyệt thẳng, buộc mở ra xem kỹ. */
  dangerous?: boolean;
  busy?: boolean;
  onApprove(): void;
  onDeny(): void;
  onOpen(): void;
  className?: string;
}

const clip = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join("")}…` : s);

/**
 * Chip nhỏ cho agent xin quyền khi chính sách permission = "chip": KHÔNG tự bung, KHÔNG gọi IPC quyền (người tích hợp nối vào callback).
 * Không phím tắt toàn cục: chỉ phím Tab/Enter trên từng nút nên không chiếm phím của ứng dụng khác (phim, game).
 */
export function AgentPermissionChip({ agent, tool, dangerous, busy, onApprove, onDeny, onOpen, className }: AgentPermissionChipProps) {
  const { t } = useTp();
  const a = clip(agent.trim() || "Agent", 24);
  const tl = clip(tool.trim() || "?", 24);
  return (
    <div className={`prf-chip prf-perm${dangerous ? " danger" : ""}${className ? ` ${className}` : ""}`} role="group" aria-label={t("permGroup", { agent: a, tool: tl })}>
      <span className="prf-chip-tx" title={dangerous ? t("permDangerous") : undefined}>
        {dangerous && <Icon name="warn" size={12} />}
        {t("permChip", { agent: a, tool: tl })}
      </span>
      <span className="prf-chip-acts">
        {!dangerous && <button type="button" className="prf-b ok" disabled={busy} aria-label={t("permApproveAria", { agent: a, tool: tl })} onClick={onApprove}>{t("permApprove")}</button>}
        <button type="button" className="prf-b" disabled={busy} aria-label={t("permDenyAria", { agent: a, tool: tl })} onClick={onDeny}>{t("permDeny")}</button>
        <button type="button" className="prf-b" aria-label={t("permOpenAria", { agent: a })} onClick={onOpen}>{t("permOpen")}</button>
      </span>
      {dangerous && <span className="prf-sr" role="note">{t("permDangerous")}</span>}
    </div>
  );
}
