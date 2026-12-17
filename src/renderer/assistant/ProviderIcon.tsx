import type { ProviderId } from "../../core/provider-types";
import type { ProviderState } from "./models";
import { Svg } from "../icons";

/**
 * Biểu tượng nhà cung cấp TỰ VẼ (hình học đơn giản, không sao chép logo thương hiệu):
 * Claude = bông tuyết 6 cánh bo tròn; Codex = dấu nhắc lệnh "›_" trong khung bo; Tự động = hai lấp lánh.
 */
export function ProviderIcon({ id, size = 16 }: { id: ProviderId | "auto"; size?: number }) {
  if (id === "claude") return (
    <Svg size={size} className="aix-pi claude"><path d="M12 4.5v15M5.5 8.25l13 7.5M5.5 15.75l13-7.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /></Svg>
  );
  if (id === "codex") return (
    <Svg size={size} className="aix-pi codex"><rect x="3.5" y="4.5" width="17" height="15" rx="4" /><path d="m8 10 2.5 2L8 14M12.5 15h3.5" /></Svg>
  );
  return (
    <Svg size={size} className="aix-pi auto"><path d="M10 4.5c.5 3.3 1.7 4.5 5 5-3.3.5-4.5 1.7-5 5-.5-3.3-1.7-4.5-5-5 3.3-.5 4.5-1.7 5-5Z" fill="currentColor" fillOpacity=".18" /><path d="M17.5 13.5c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5Z" /></Svg>
  );
}

/** Chấm trạng thái: xanh sẵn sàng, vàng chưa đăng nhập, xám chưa cài / chưa rõ. Luôn kèm nhãn chữ cho trình đọc màn hình. */
export function StatusDot({ state, label }: { state: ProviderState; label: string }) {
  return <span className={`aix-dot ${state}`} role="img" aria-label={label} title={label} />;
}
