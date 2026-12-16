import { createRoot } from "react-dom/client";
import { Settings } from "./Settings";
import { ErrorBoundary } from "./ErrorBoundary";
import "./settings.css";

createRoot(document.getElementById("root")!).render(<ErrorBoundary><Settings /></ErrorBoundary>);
