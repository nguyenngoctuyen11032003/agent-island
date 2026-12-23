// Thứ tự import ở đây chính là thứ tự nạp CSS: island.css (nền) -> CSS do component tự import
// (shelf.css) -> CSS riêng của từng tính năng -> a11y.css (cuối cùng). Giữ island.css ở dòng đầu.
import "./design/tokens.css";
import "./design/components.css";
import "./island.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { LiveRegion } from "./design";
import { warmText } from "./island/warm-text";
// CSS riêng của từng tính năng: phải import SAU island.css (xem feature-styles.island.ts).
import "./feature-styles.island";
// Hệ kích thước gọn của khung bung: đè lên CSS tính năng nên phải nạp sau.
import "./island-compact.css";
// Ngôn ngữ hình ảnh của island (đen phẳng, mỗi trang một màu): đè lên hệ kính, nạp sau cùng trước a11y.
import "./live-look.css";
import "./styles/a11y.css?island";

createRoot(document.getElementById("root")!).render(<ErrorBoundary island><LiveRegion><App /></LiveRegion></ErrorBoundary>);
warmText(document.body);
