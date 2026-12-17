// Thứ tự import ở đây chính là thứ tự nạp CSS: island.css (nền) -> CSS do component tự import
// (shelf.css) -> CSS riêng của từng tính năng -> a11y.css (cuối cùng). Giữ island.css ở dòng đầu.
import "./design/tokens.css";
import "./design/components.css";
import "./island.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { LiveRegion } from "./design";
// CSS riêng của từng tính năng: phải import SAU island.css (xem feature-styles.island.ts).
import "./feature-styles.island";
import "./styles/a11y.css?island";

createRoot(document.getElementById("root")!).render(<ErrorBoundary island><LiveRegion><App /></LiveRegion></ErrorBoundary>);
