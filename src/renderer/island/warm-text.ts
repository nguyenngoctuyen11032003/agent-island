/**
 * Nạp sẵn phông chữ lúc rảnh. Lần bung đầu tiên từng khựng 50–85 ms chỉ vì trình duyệt phải tìm và nạp từng độ đậm của phông hệ thống
 * ngay giữa hoạt ảnh; dàn trước mỗi độ đậm một lần (ngoài màn hình, mỗi lượt rảnh một phần nhỏ) thì lần bung đầu cũng mượt như các lần sau.
 */
const SAMPLE = "Aăâđêôơưạếộữ 0123456789 :·…%";
const FAMILIES = ["var(--ai-font)", "var(--ai-font-display)"] as const;
/** Chi phí nằm ở lần đầu của mỗi cặp (độ đậm, họ phông), ~10 ms; thêm cỡ chữ gần như miễn phí nên chỉ cần một cỡ. Mỗi lượt rảnh một cặp. */
export const WARM_STEPS = [400, 600, 500, 700].flatMap((w) => FAMILIES.map((f) => `<span style="font:${w} 13px ${f}">${SAMPLE}</span>`));

/** Trả hàm hủy. `host` phải nằm trong cây có biến phông (body). */
export function warmText(host: HTMLElement, delayMs = 1200): () => void {
  let idle = 0, i = 0;
  const step = () => {
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden;contain:strict;width:2000px;height:200px;pointer-events:none";
    box.innerHTML = WARM_STEPS[i]!;
    host.appendChild(box);
    void box.lastElementChild?.getBoundingClientRect(); // ép dàn chữ ngay trong lúc rảnh
    box.remove();
    if (++i < WARM_STEPS.length) idle = requestIdleCallback(step, { timeout: 3000 });
  };
  const t = setTimeout(() => { idle = requestIdleCallback(step, { timeout: 3000 }); }, delayMs);
  return () => { clearTimeout(t); cancelIdleCallback(idle); };
}
