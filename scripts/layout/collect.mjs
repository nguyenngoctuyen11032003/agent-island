// Phần chạy TRONG trang: thu thập cây hộp bao (getBoundingClientRect) của một khung island để phần Node (geometry.mjs) phân tích.
// Tách đôi để phần phân tích là hàm thuần, kiểm thử được bằng số liệu giả (tests/island-css/layout-geometry.test.ts).
// Dùng: `await cdp.eval(`(${COLLECT_SRC})(${JSON.stringify(sel)})`)`.

export const COLLECT_SRC = String(function collect(rootSel) {
  const root = document.querySelector(rootSel);
  if (!root) return null;
  const R = (r) => ({ x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) });
  const clip = root.querySelector(".iv-clip") || root;
  const nodes = [];
  const squeezed = [];
  const ownText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) return true; return false; };
  const idOf = new Map();
  const closestAttr = (el, name) => { const a = el.closest("[" + name + "]"); return a ? (a.getAttribute(name) || "(không lý do)") : null; };
  const label = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
    return el.tagName.toLowerCase() + (cls ? "." + cls : "");
  };
  const alpha = (c) => {
    if (!c || c === "transparent") return 0;
    const sl = /\/\s*([\d.]+)(%?)\s*\)/.exec(c); // color(srgb r g b / a), oklab(... / a)
    if (sl) return parseFloat(sl[1]) / (sl[2] ? 100 : 1);
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return /^(color|oklab|oklch|lab|lch|hsl)/.test(c) ? 1 : 0;
    const p = m[1].split(/[ ,/]+/).filter(Boolean);
    return p.length > 3 ? parseFloat(p[3]) : 1;
  };
  const textRect = (el) => {
    let r = null;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.nodeValue || !n.nodeValue.trim()) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const b of rg.getClientRects()) { if (b.width < 0.5 || b.height < 0.5) continue; r = r ? { l: Math.min(r.l, b.left), t: Math.min(r.t, b.top), r: Math.max(r.r, b.right), b: Math.max(r.b, b.bottom) } : { l: b.left, t: b.top, r: b.right, b: b.bottom }; }
    }
    return r ? { x: +r.l.toFixed(2), y: +r.t.toFixed(2), w: +(r.r - r.l).toFixed(2), h: +(r.b - r.t).toFixed(2) } : null;
  };
  // Hộp nhìn thấy = hộp bao giao với mọi tổ tiên cắt nội dung (overflow ẩn/cuộn) BÊN TRONG khung; bản thân khung island không tính
  // (để phát hiện nội dung tràn ra ngoài khung). Chữ bị cắt bằng dấu … không được tính là tràn.
  const clipOf = (el) => {
    let c = null;
    for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
      if (p.classList.contains("iv-clip") || p.classList.contains("iv-frame")) break;
      const s = getComputedStyle(p);
      const clips = (v) => v !== "visible";
      if (!clips(s.overflowX) && !clips(s.overflowY)) continue;
      const r = p.getBoundingClientRect();
      const b = { l: clips(s.overflowX) ? r.left : -1e9, r: clips(s.overflowX) ? r.right : 1e9, t: clips(s.overflowY) ? r.top : -1e9, b: clips(s.overflowY) ? r.bottom : 1e9 };
      c = c ? { l: Math.max(c.l, b.l), r: Math.min(c.r, b.r), t: Math.max(c.t, b.t), b: Math.min(c.b, b.b) } : b;
    }
    return c;
  };
  const clampTo = (r, c) => {
    if (!r || !c) return r;
    const l = Math.max(r.x, c.l), t = Math.max(r.y, c.t), rr = Math.min(r.x + r.w, c.r), bb = Math.min(r.y + r.h, c.b);
    return rr - l > 0.5 && bb - t > 0.5 ? { x: +l.toFixed(2), y: +t.toFixed(2), w: +(rr - l).toFixed(2), h: +(bb - t).toFixed(2) } : null;
  };
  const selfClip = (el, r) => {
    const s = getComputedStyle(el);
    const ex = s.overflowX !== "visible", ey = s.overflowY !== "visible";
    return ex || ey ? { l: ex ? r.left : -1e9, r: ex ? r.right : 1e9, t: ey ? r.top : -1e9, b: ey ? r.bottom : 1e9 } : null;
  };
  const walk = (el, parentId, underSvg) => {
    for (const c of el.children) {
      const tag = c.tagName.toLowerCase();
      if (tag === "script" || tag === "style") continue;
      const cs = getComputedStyle(c);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (c.classList.contains("ros-sr") || c.classList.contains("iv-bg") || c.classList.contains("sr-only")) continue;
      const rc = c.getBoundingClientRect();
      // Chữ chỉ dành cho trình đọc màn hình (1×1px) và nội dung trong <details> đang đóng không nhìn thấy: bỏ qua.
      if ((rc.width <= 1.01 && rc.height <= 1.01) || cs.clipPath === "inset(50%)") continue;
      const dt = c.closest("details:not([open])");
      if (dt && root.contains(dt) && !c.closest("summary")) continue;
      const isSvgPart = underSvg || (tag !== "svg" && c instanceof SVGElement);
      const display = cs.display;
      if (display === "contents") { walk(c, parentId, underSvg); continue; }
      if (rc.width === 0 && rc.height === 0) { continue; }
      // Chữ một dòng bị ép còn chưa tới một ký tự (hộp rộng ~0 không vào được `nodes` vì không còn gì để thấy): ghi riêng.
      if (!isSvgPart && display !== "inline" && cs.overflowX !== "visible" && c.scrollWidth > c.clientWidth + 1 && c.clientWidth < parseFloat(cs.fontSize) * 1.2 && ownText(c) && !c.closest("[data-clip-ok]")) squeezed.push({ label: label(c), near: label(el), cw: c.clientWidth, sw: c.scrollWidth });
      const id = nodes.length;
      idOf.set(c, id);
      const clip = clipOf(c);
      let tr = isSvgPart ? null : textRect(c);
      if (tr) { const sc = selfClip(c, rc); const cc = clip && sc ? { l: Math.max(clip.l, sc.l), r: Math.min(clip.r, sc.r), t: Math.max(clip.t, sc.t), b: Math.min(clip.b, sc.b) } : clip || sc; tr = clampTo(tr, cc); }
      const vrect = clampTo(R(rc), clip);
      if (!vrect) continue;
      const hasText = !!tr;
      const bgA = alpha(cs.backgroundColor);
      const hasBorder = ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(cs["border" + s + "Width"]) > 0 && alpha(cs["border" + s + "Color"]) > 0);
      const hasBgImg = cs.backgroundImage !== "none";
      const node = {
        id, parent: parentId, label: label(c), tag, rect: vrect, full: R(rc), tr,
        display, position: cs.position, dir: cs.flexDirection, wrap: cs.flexWrap, grow: parseFloat(cs.flexGrow) || 0, justify: cs.justifyContent,
        gap: parseFloat(cs.columnGap) || 0, ml: parseFloat(cs.marginLeft) || 0, mr: parseFloat(cs.marginRight) || 0,
        opacity: parseFloat(cs.opacity) * (parentId >= 0 ? nodes[parentId].opacity : 1), // độ mờ thật: cha mờ hẳn thì con cũng không thấy
        paint: !isSvgPart && (bgA > 0.02 || hasBorder || hasBgImg),
        icon: tag === "svg" || tag === "img" || tag === "canvas" || tag === "video",
        hasText, fs: parseFloat(cs.fontSize) || 0,
        ox: cs.overflowX, oy: cs.overflowY, tov: cs.textOverflow, clamp: cs.webkitLineClamp && cs.webkitLineClamp !== "none" ? cs.webkitLineClamp : "",
        sw: c.scrollWidth, cw: c.clientWidth, sh: c.scrollHeight, ch: c.clientHeight,
        aria: c.getAttribute("aria-hidden") === "true",
        okOverlap: closestAttr(c, "data-overlap-ok"), okGap: closestAttr(c, "data-gap-ok"), okAlign: closestAttr(c, "data-align-ok"), okEdge: closestAttr(c, "data-edge-ok"), okClip: closestAttr(c, "data-clip-ok"),
        pe: cs.pointerEvents,
      };
      nodes.push(node);
      if (!isSvgPart && tag !== "svg") walk(c, id, false);
      else if (tag === "svg") { /* không đi vào con của svg: icon là một khối */ }
    }
  };
  const rootId = 0;
  nodes.push({ id: 0, parent: -1, label: label(root), tag: root.tagName.toLowerCase(), rect: R(root.getBoundingClientRect()), tr: null, display: getComputedStyle(root).display, position: "relative", dir: "row", wrap: "nowrap", grow: 0, justify: "normal", gap: 0, ml: 0, mr: 0, opacity: 1, paint: false, icon: false, hasText: false, vb: null, ox: "visible", oy: "visible", tov: "clip", clamp: "", sw: 0, cw: 0, sh: 0, ch: 0, aria: false, okOverlap: null, okGap: null, okAlign: null, okEdge: null, okClip: null, pe: "auto" });
  idOf.set(root, 0);
  walk(root, rootId, false);
  // Hộp nhìn thấy (vb) = hợp của chữ, icon, nền/viền của phần tử và mọi con: nút trong suốt chỉ có icon thì vb ôm sát icon.
  const u = (a, b) => { if (!a) return b; if (!b) return a; const l = Math.min(a.x, b.x), t = Math.min(a.y, b.y), r = Math.max(a.x + a.w, b.x + b.w), bt = Math.max(a.y + a.h, b.y + b.h); return { x: l, y: t, w: +(r - l).toFixed(2), h: +(bt - t).toFixed(2) }; };
  for (const n of nodes) n.vb = (n.paint || n.icon) ? n.rect : null;
  for (const n of nodes) if (n.tr) n.vb = u(n.vb, n.tr);
  for (let i = nodes.length - 1; i > 0; i--) { const n = nodes[i]; if (!n.vb || n.parent < 0) continue; const P = nodes[n.parent].rect; const inside = n.vb.x >= P.x - 1 && n.vb.y >= P.y - 1 && n.vb.x + n.vb.w <= P.x + P.w + 1 && n.vb.y + n.vb.h <= P.y + P.h + 1; if (n.position !== "absolute" || inside) nodes[n.parent].vb = u(nodes[n.parent].vb, n.vb); }
  const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ai-text-scale")) || 1;
  return { frame: R(clip.getBoundingClientRect()), root: R(root.getBoundingClientRect()), nodes, squeezed, scale };
});
