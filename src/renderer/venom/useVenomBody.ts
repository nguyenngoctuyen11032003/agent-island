// Đảo báo cho main hình thân, màu và điều kiện của hiệu ứng Venom. Chỉ gửi khi đổi; công tắc tắt thì không gắn gì.
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { VenomBody, VenomRect } from "../../core/venom-geometry";
import { opaqueColor, sameVenomReport, venomEligible, type VenomReport } from "../../core/venom-scene";

const AVOID_PAD = 6, SETTLE_MS = 120, THEME_MS = 320;

export interface VenomBodyInput {
  on: boolean; mode: "pill" | "notice" | "expanded"; bubbles: boolean; radius: number; orbPhase: string;
  reduced: boolean; saving: boolean; ghost: boolean; hidden: boolean; cuBusy: boolean; ready: boolean;
}
type Refs = { box: RefObject<HTMLElement | null>; bubble: RefObject<HTMLElement | null>; stage: RefObject<HTMLElement | null> };

const send = (r: VenomReport | null) => { window.island?.venom?.invoke("body", r).catch(() => { /* main chưa đăng ký kênh: nó sẽ hỏi lại bằng venom:ask */ }); };
const rectOf = (el: Element): VenomRect => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const bodyOf = (b: VenomRect, r: number): VenomBody => ({ ...b, r: Math.min(r, b.w / 2, b.h / 2) });

export function useVenomBody(refs: Refs, i: VenomBodyInput): void {
  const last = useRef<VenomReport | null>(null);
  useLayoutEffect(() => {
    const clear = () => { if (last.current) { last.current = null; send(null); } };
    if (!i.on) { clear(); return; }
    if (!i.ready) return;
    const forced = window.matchMedia("(forced-colors: active)");
    let settle: number | null = null;
    let late: number | null = null;
    let prevBubbles = "";
    const watched = new WeakSet<Element>();
    const padded = (el: Element): VenomRect => { const r = rectOf(el); return { x: r.x - AVOID_PAD, y: r.y - AVOID_PAD, w: r.w + 2 * AVOID_PAD, h: r.h + 2 * AVOID_PAD }; };
    const bubbleEls = () => Array.from(refs.box.current?.querySelectorAll<HTMLElement>(".iv-bubble") ?? []);

    function measure(): VenomReport | null {
      const box = refs.box.current, stage = refs.stage.current;
      if (!box || !stage) return null;
      let bodies: VenomBody[] = [];
      let color: string | null = null;
      let unsettled = false;
      if (i.bubbles) {
        const els = bubbleEls().slice(0, 2);
        bodies = els.map((el) => { const r = rectOf(el); return bodyOf(r, r.h / 2); });
        color = els[0] ? opaqueColor(getComputedStyle(els[0]).backgroundColor) : null;
        // hai bong bóng tự chuyển động, không có data-flip: chờ hai lần đo liền nhau bằng nhau
        const key = JSON.stringify(bodies.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)]));
        unsettled = key !== prevBubbles;
        prevBubbles = key;
        if (unsettled && settle === null) settle = window.setTimeout(() => { settle = null; update(); }, SETTLE_MS);
      } else {
        bodies = [bodyOf(rectOf(box), i.radius)];
        color = opaqueColor(getComputedStyle(box).backgroundColor);
      }
      bodies = bodies.filter((b) => b.w > 0 && b.h > 0);
      // Chỗ sợi không được vẽ đè: bong bóng trò chuyện.
      const talk = refs.bubble.current;
      const covers = talk?.dataset.shown === "true" ? [talk] : [];
      const avoid = covers.map(padded).filter((r) => r.w > 2 * AVOID_PAD && r.h > 2 * AVOID_PAD).slice(0, 8);
      const eligible = !unsettled && color !== null && bodies.length > 0 && venomEligible({
        on: i.on, mode: i.mode, orbPhase: i.orbPhase,
        flipping: !!box.parentElement?.hasAttribute("data-flip"),
        reduced: i.reduced, saving: i.saving, forcedColors: forced.matches, ghost: i.ghost, hidden: i.hidden || document.hidden, cuBusy: i.cuBusy,
      });
      return { bodies, color: color ?? "", avoid, eligible };
    }

    function update() {
      // observe() lại một phần tử đã theo dõi là kích thêm một lần đo: thành vòng lặp theo khung hình.
      // Bong bóng và thẻ có thể bị thay bằng phần tử mới, nên dò lại mỗi lần đo.
      for (const el of bubbleEls()) if (!watched.has(el)) { watched.add(el); ro.observe(el); }
      const next = measure();
      if (!next || sameVenomReport(last.current, next)) return;
      last.current = next;
      send(next);
    }

    const ro = new ResizeObserver(update);
    const mo = new MutationObserver(update);
    const frame = refs.box.current?.parentElement;
    if (frame) { ro.observe(frame); mo.observe(frame, { attributes: true, attributeFilter: ["data-flip", "style"] }); }
    if (i.bubbles && refs.box.current) mo.observe(refs.box.current, { childList: true, subtree: true });
    // Đổi giao diện chỉ đổi style/class của .stage; nền kính còn chuyển màu 0,25 s nên đo thêm một lần sau đó.
    const theme = new MutationObserver(() => {
      update();
      if (late !== null) window.clearTimeout(late);
      late = window.setTimeout(() => { late = null; update(); }, THEME_MS);
    });
    if (refs.stage.current) theme.observe(refs.stage.current, { attributes: true, attributeFilter: ["style", "class"] });
    // Đổi căn lề: thân dời chỗ trong cửa sổ mà không đổi cỡ, phải đo lại.
    if (refs.stage.current) mo.observe(refs.stage.current, { attributes: true, attributeFilter: ["data-align"] });
    if (refs.bubble.current) mo.observe(refs.bubble.current, { attributes: true, attributeFilter: ["data-shown"] });
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", update);
    forced.addEventListener("change", update);
    const offAsk = window.island?.venom?.on("ask", () => { last.current = null; update(); });
    update();
    return () => {
      ro.disconnect(); mo.disconnect(); theme.disconnect();
      if (late !== null) window.clearTimeout(late);
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", update);
      forced.removeEventListener("change", update);
      offAsk?.();
      if (settle !== null) window.clearTimeout(settle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i.on, i.ready, i.mode, i.bubbles, i.radius, i.orbPhase, i.reduced, i.saving, i.ghost, i.hidden, i.cuBusy]);
}
