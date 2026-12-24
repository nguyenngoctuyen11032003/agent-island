/**
 * Đo bề rộng TỰ NHIÊN của viên thuốc (px, số nguyên): tổng bề rộng tự nhiên từng phần con + `gap` + đệm hai bên.
 * Cùng công thức với khối đo trong App.tsx (viên thuốc co giãn theo nội dung như Dynamic Island), tách ra để khung kiểm tra bố cục
 * (scripts/layout-check.mjs) dùng đúng một công thức. Không còn phần tử `.pill-gap` (khoảng cách giữa cụm trái/phải nay do `gap` +
 * `margin-inline-start` của cụm phải), nên mọi phần con đều được cộng theo bề rộng thật của nó.
 */
function natural(k: HTMLElement): number {
  const ks = getComputedStyle(k);
  const margins = (e: HTMLElement) => { const s = getComputedStyle(e); return (parseFloat(s.marginLeft) || 0) + (parseFloat(s.marginRight) || 0); };
  let full = k.getBoundingClientRect().width;
  // Phần có chữ (.pl/.pr) có thể đang bị bóp (flex-shrink) theo bề rộng viên thuốc hiện tại: lấy bề rộng chữ thật (scrollWidth)
  // thay vì bề rộng đang hiển thị, nếu không viên thuốc không bao giờ nở lại.
  if (k.classList.contains("pl") || k.classList.contains("pr")) {
    const parts = Array.from(k.children) as HTMLElement[];
    full = parts.reduce((t, c) => t + (c.classList.contains("chip-text") ? c.scrollWidth + 0.5 : c.getBoundingClientRect().width) + margins(c), 0)
      + (parseFloat(ks.columnGap) || 0) * Math.max(0, parts.length - 1);
  }
  const max = parseFloat(ks.maxWidth);
  return Math.min(full, Number.isFinite(max) ? max : Infinity) + (parseFloat(ks.marginLeft) || 0) + (parseFloat(ks.marginRight) || 0);
}

/** Phần con định vị tuyệt đối (thanh tiến độ mỏng, lớp trang trí) không nằm trong luồng nên không góp vào bề rộng tự nhiên. */
const inFlow = (k: HTMLElement) => { const pos = getComputedStyle(k).position; return pos !== "absolute" && pos !== "fixed"; };

/** 0 nếu viên thuốc chưa có phần con. */
export function measurePillNatural(p: HTMLElement): number {
  const kids = (Array.from(p.children) as HTMLElement[]).filter(inFlow);
  if (!kids.length) return 0;
  const cs = getComputedStyle(p);
  const gap = parseFloat(cs.columnGap) || 0;
  // Anh em nằm trong luồng (huy hiệu hồ sơ, chip tải, MovieEdge): cùng hàng với viên thuốc nên phải chừa chỗ.
  const extras = (Array.from(p.parentElement?.children ?? []) as HTMLElement[]).filter((k) => k !== p && inFlow(k));
  const w = [...kids, ...extras].reduce((t, k) => t + natural(k), 0) + gap * (kids.length + extras.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  return Math.ceil(w);
}

/** Bề rộng dàn trang của một phần con (không tính scale đang hoạt ảnh). `<svg>` không có offsetWidth: cộng thẳng sẽ ra NaN và bỏ luôn phép đo. */
const layoutWidth = (k: HTMLElement) => k.offsetWidth ?? (parseFloat(getComputedStyle(k).width) || 0);

/** Bề rộng tự nhiên của bong bóng CHÍNH (chế độ tách đôi): chữ tính theo bề rộng thật, không theo chỗ đang bị bóp.
 *  `withText=false`: chỉ phần không co được (chữ tính bằng 0). */
export function measureBubbleNatural(b: HTMLElement, withText = true): number {
  const kids = (Array.from(b.children) as HTMLElement[]).filter(inFlow);
  if (!kids.length) return 0;
  const cs = getComputedStyle(b);
  const w = kids.reduce((t, k) => t + (k.classList.contains("iv-bubble-text") ? !withText ? 0 : Math.min(k.scrollWidth + 1, parseFloat(getComputedStyle(k).maxWidth) || Infinity) : layoutWidth(k)), 0);
  return Math.ceil(w + (parseFloat(cs.columnGap) || 0) * (kids.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight));
}
