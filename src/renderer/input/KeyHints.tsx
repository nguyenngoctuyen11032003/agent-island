import { useActiveKeyHints } from "./keys";
import { useInputT } from "./use-input-t";

export interface KeyHintsProps {
  /** Chỉ hiện khi đang điều khiển bằng bàn phím (chế độ tập trung / vừa bấm phím). */
  visible: boolean;
  /** Gợi ý cố định thêm (đã dịch): phím + nhãn. */
  extra?: ReadonlyArray<{ key: string; label: string }>;
  /** Có gợi ý phím điều hướng dock mặc định (mũi tên, Enter, Esc). */
  dock?: boolean;
}

/** Dải gợi ý phím: nhóm phím điều hướng dock + phím chữ của màn hình hiện tại. */
export function KeyHints({ visible, extra, dock = true }: KeyHintsProps) {
  const t = useInputT();
  const screen = useActiveKeyHints();
  if (!visible) return null;
  const items: Array<{ key: string; label: string }> = [
    ...(dock ? [
      { key: t("keyArrows"), label: t("hintMove") },
      { key: t("keyEnter"), label: t("hintOpen") },
      { key: t("keyEsc"), label: t("hintBack") },
    ] : []),
    ...screen.map((h) => ({ key: h.key, label: h.label })),
    ...(extra ?? []),
  ];
  if (items.length === 0) return null;
  return (
    <ul className="inp-hints" role="list" aria-label={t("hintsLabel")}>
      {items.map((h, i) => (
        <li key={`${h.key}-${i}`} className="inp-hint"><kbd className="inp-kbd">{h.key}</kbd><span className="inp-hint-label">{h.label}</span></li>
      ))}
    </ul>
  );
}
