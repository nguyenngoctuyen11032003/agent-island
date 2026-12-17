// Thứ tự import ở đây chính là thứ tự nạp CSS: settings.css (nền) -> CSS do component tự import
// (updates.css) -> CSS riêng của từng tính năng -> a11y.css (cuối cùng). Giữ settings.css ở dòng đầu.
import "./design/tokens.css";
import "./design/components.css";
import "./settings.css";
import { createRoot } from "react-dom/client";
import { Settings } from "./Settings";
import { ErrorBoundary } from "./ErrorBoundary";
import { LiveRegion } from "./design";
// CSS riêng của từng tính năng cũng dùng cho trang Cài đặt của tính năng đó: import SAU settings.css.
import "./feature-styles.settings";
import "./styles/a11y.css?settings";

// Màu/cỡ chữ của Cài đặt do Settings.tsx tự áp từ settings.features.ui (cửa sổ này không nhận state đẩy).
createRoot(document.getElementById("root")!).render(<ErrorBoundary><LiveRegion><Settings /></LiveRegion></ErrorBoundary>);
