import "./design/tokens.css";
import "./design/components.css";
import { createRoot } from "react-dom/client";
import { CuOverlay } from "./cu/Overlay";
import { LiveRegion, useUiSettings } from "./design";
import "./cu/overlay.css";
import "./styles/a11y.css?cuoverlay";

function Root() {
  useUiSettings();
  return <CuOverlay />;
}

createRoot(document.getElementById("root")!).render(<LiveRegion><Root /></LiveRegion>);
