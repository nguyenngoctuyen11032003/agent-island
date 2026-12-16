import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import "./island.css";

createRoot(document.getElementById("root")!).render(<ErrorBoundary island><App /></ErrorBoundary>);
