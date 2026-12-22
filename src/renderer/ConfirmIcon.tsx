import { useEffect, useState } from "react";
import { Button, IconButton } from "./design";

function useArm(): [boolean, (v: boolean) => void] {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const h = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(h); }, [armed]);
  return [armed, setArmed];
}

/** Nút chữ hai bước, giữ nguyên nhãn đọc được (aria-label). */
export function ConfirmText({ text, confirm, label, variant = "ghost", onConfirm }: { text: string; confirm: string; label: string; variant?: "ghost" | "danger"; onConfirm(): unknown }) {
  const [armed, setArmed] = useArm();
  return (
    <Button size="sm" variant={armed ? "danger" : variant} aria-label={armed ? `${confirm} ${label}` : label} onBlur={() => setArmed(false)}
      onClick={() => { if (!armed) { setArmed(true); return; } setArmed(false); void onConfirm(); }}>{armed ? confirm : text}</Button>
  );
}

/** Nút biểu tượng hai bước cho thao tác xóa: bấm lần đầu đổi thành chữ xác nhận, tự trả lại sau 4 giây hoặc khi rời focus. */
export function ConfirmIcon({ icon, label, confirm, size = 14, onConfirm }: { icon: string; label: string; confirm: string; size?: number; onConfirm(): unknown }) {
  const [armed, setArmed] = useArm();
  if (!armed) return <IconButton icon={icon} size={size} label={label} onClick={() => setArmed(true)} />;
  return <Button size="sm" variant="danger" autoFocus aria-label={`${confirm} ${label}`} onBlur={() => setArmed(false)} onClick={() => { setArmed(false); void onConfirm(); }}>{confirm}</Button>;
}
