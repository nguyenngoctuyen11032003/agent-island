// Trang của dấu chỉ vị trí (cửa sổ nhỏ đi theo điểm trợ lý sắp thao tác). Không React, không vòng lặp vẽ: chỉ đặt thuộc tính khi main gửi trạng thái, CSS lo phần còn lại.
import "./design/tokens.css";
import "./cu/pointer.css";
import type { PointerView } from "../core/cu/pointer";
import { makeCuT } from "./cu/i18n";
import { pointerLabel } from "./cu/pointer-label";
import { syncHtmlLang } from "./html-lang";

const root = document.documentElement, el = document.getElementById("p")!, tag = el.querySelector(".cuo-ptr-tag")!;

window.island.cu.on("pointer", (v: PointerView) => {
  syncHtmlLang(v.lang);
  root.setAttribute("data-scheme", v.scheme); root.setAttribute("data-motion", v.motion);
  root.style.setProperty("--ai-text-scale", String(v.textScale));
  root.style.setProperty("--cuo-hx", `${v.hx}px`); root.style.setProperty("--cuo-hy", `${v.hy}px`);
  if (v.phase !== "off") {
    const s = pointerLabel(v, makeCuT(v.lang)); // tên nút là chữ lạ từ màn hình: chỉ đặt bằng textContent
    if (tag.textContent !== s) tag.textContent = s;
  }
  el.dataset.side = v.right ? "right" : "left"; el.dataset.vside = v.below ? "below" : "above";
  // Hai nhịp giống hệt nhau thay phiên: đổi tên hoạt ảnh là chạy lại từ đầu, không phải ép tính lại bố cục.
  if (v.phase === "act") el.dataset.beat = v.beat % 2 ? "a" : "b"; else if (v.phase !== "off") delete el.dataset.beat;
  el.dataset.phase = v.phase;
});
