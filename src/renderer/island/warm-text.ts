/**
 * Nạp sẵn phông chữ lúc rảnh. Lần bung đầu tiên từng khựng 50–85 ms chỉ vì trình duyệt phải tìm và nạp từng độ đậm của phông hệ thống
 * ngay giữa hoạt ảnh; dàn trước mỗi độ đậm một lần (ngoài màn hình, mỗi lượt rảnh một độ đậm) thì lần bung đầu cũng mượt như các lần sau.
 */
const SAMPLE = "Aăâđêôơưạếộữ 0123456789 :·…%";
const WEIGHTS = [400, 600, 500, 700] as const;
const SIZES = [11, 12, 13, 14, 16, 20, 28] as const;
const FAMILIES = ["var(--ai-font)", "var(--ai-font-display)"] as const;

export function warmTextHtml(weight: number): string {
  return FAMILIES.map((f) => SIZES.map((s) => `<span style="font:${weight} ${s}px ${f}">${SAMPLE}</span>`).join("")).join("");
}

/** Trả hàm hủy. `host` phải nằm trong cây có biến phông (body). */
export function warmText(host: HTMLElement, delayMs = 1200): () => void {
  let idle = 0, i = 0;
  const step = () => {
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden;contain:strict;width:2000px;height:200px;pointer-events:none";
    box.innerHTML = warmTextHtml(WEIGHTS[i]!);
    host.appendChild(box);
    void box.lastElementChild?.getBoundingClientRect(); // ép dàn chữ ngay trong lúc rảnh
    box.remove();
    if (++i < WEIGHTS.length) idle = requestIdleCallback(step, { timeout: 3000 });
  };
  const t = setTimeout(() => { idle = requestIdleCallback(step, { timeout: 3000 }); }, delayMs);
  return () => { clearTimeout(t); cancelIdleCallback(idle); };
}
