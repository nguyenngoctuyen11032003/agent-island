import "./design/tokens.css";
import "./design/components.css";
import { createRoot } from "react-dom/client";
import { Launcher } from "./Launcher";
import { LiveRegion, useUiSettings } from "./design";
import "./launcher.css";
import "./styles/launcher.css";
import "./styles/a11y.css?launcher";

function Root() {
  useUiSettings();
  return <Launcher />;
}

createRoot(document.getElementById("root")!).render(<LiveRegion><Root /></LiveRegion>);
