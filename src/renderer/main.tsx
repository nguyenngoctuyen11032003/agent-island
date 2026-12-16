import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import "./island.css";

// CSS riêng của từng tính năng (src/renderer/styles/<ns>.css), nạp sau island.css.
import.meta.glob("./styles/*.css", { eager: true });

createRoot(document.getElementById("root")!).render(<ErrorBoundary island><App /></ErrorBoundary>);
