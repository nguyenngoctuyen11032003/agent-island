// Thứ tự import ở đây chính là thứ tự nạp CSS: settings.css (nền) -> CSS do component tự import
// (updates.css) -> CSS riêng của từng tính năng. Giữ settings.css ở dòng đầu.
import "./design/tokens.css";
import "./design/components.css";
import "./settings.css";
import { createRoot } from "react-dom/client";
import { Settings } from "./Settings";
import { ErrorBoundary } from "./ErrorBoundary";
// CSS riêng của từng tính năng cũng dùng cho trang Cài đặt của tính năng đó: import SAU settings.css.
import "./feature-styles.settings";

createRoot(document.getElementById("root")!).render(<ErrorBoundary><Settings /></ErrorBoundary>);
