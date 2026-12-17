import "./design/tokens.css";
import "./design/components.css";
import { createRoot } from "react-dom/client";
import { Launcher } from "./Launcher";
import "./launcher.css";

createRoot(document.getElementById("root")!).render(<Launcher />);
