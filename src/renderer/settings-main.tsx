import { createRoot } from "react-dom/client";
import { Settings } from "./Settings";
import { ErrorBoundary } from "./ErrorBoundary";
import "./settings.css";

// CSS riêng của từng tính năng (src/renderer/styles/<ns>.css) cũng dùng cho trang Cài đặt của tính năng đó.
import.meta.glob("./styles/*.css", { eager: true });

createRoot(document.getElementById("root")!).render(<ErrorBoundary><Settings /></ErrorBoundary>);
