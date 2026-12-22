// Hàm ĐO BỐ CỤC chạy TRONG trang (tiêm qua CDP: `(${measureLayout})(opts)`), dùng cho scripts/layout/pages.mjs.
// Thuần DOM (getBoundingClientRect/getComputedStyle), không phụ thuộc gì; trả về JSON thuần.
//
// Mỗi phát hiện: { kind, sev: "error"|"warn", at: "<đường dẫn ngắn tới phần tử>", text?: "<chữ>", detail: "<số đo>" }
//   page-hscroll      trang cuộn ngang (scrollWidth > cửa sổ)
//   hscroll-box       hộp cuộn ngang ngoài ý muốn (overflow-x auto/scroll mà nội dung rộng hơn hộp)
//   clipped           hộp overflow hidden/clip cắt mất nội dung (scrollWidth/scrollHeight > client) và có chữ/điều khiển bên trong
//   truncated         chữ bị cắt "…" (text-overflow: ellipsis / line-clamp) — warn
//   escapes-parent    phần tử vượt ra ngoài hộp cha theo chiều ngang (hàng điều khiển tràn thẻ)
//   overflow-card     chữ/điều khiển vượt khỏi thẻ (hộp có viền/nền) gần nhất
//   overlap           hai phần tử con (chữ/icon/điều khiển/chấm/huy hiệu) giao nhau; bỏ qua nếu có `data-overlap-ok="<lý do>"`
//   touching          hai phần tử liền hàng dính sát nhau (khoảng cách 0–2 px) mà không cùng một dòng chữ
//   uneven-gap        hàng flex (≥ 3 con) có khoảng cách giữa các con lệch nhau > 6 px
//   wide-gap          hàng flex xếp đầu dòng có khoảng trống lớn bất thường giữa hai con liền kề (warn: cần xem ảnh)
//   row-misaligned    các hàng `.row` cùng thẻ: lề trái tiêu đề / lề phải điều khiển lệch nhau
//   v-gap             khoảng cách dọc giữa các khối con liền kề lệch nhau nhiều hoặc quá lớn (warn)
//   tiny-hit          nút/điều khiển cao hoặc rộng dưới 16 px (khó bấm) — warn
//   empty-page        trang không có nội dung nhìn thấy
//   placeholder-text  chữ kiểu "sắp có/coming soon/TODO" còn trong giao diện
//
// opts: { root?: selector, ignore?: selector[], minOverlap?: number }
export function measureLayout(opts) {
  opts = opts || {};
  const rootSel = opts.root || "body";
  const root = document.querySelector(rootSel) || document.body;
  const vw = window.innerWidth;
  const out = [];
  const seen = new Set();
  const push = (f) => {
    const key = f.kind + "|" + f.at + "|" + (f.detail || "").slice(0, 60);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };
  const R = (e) => e.getBoundingClientRect();
  const cs = (e) => getComputedStyle(e);
  const label = (e) => {
    const parts = [];
    let n = e;
    for (let i = 0; n && n.nodeType === 1 && n !== document.body && i < 5; i++, n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) s += "#" + n.id;
      const c = (typeof n.className === "string" ? n.className : "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
      if (c) s += "." + c;
      const sid = n.getAttribute && n.getAttribute("data-sid");
      if (sid) s += "[" + sid + "]";
      parts.unshift(s);
    }
    return parts.join(" > ");
  };
  const snippet = (e) => ((e.getAttribute && (e.getAttribute("aria-label") || e.getAttribute("title"))) || e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const isShown = (e, c) => {
    if (c.display === "none" || c.visibility === "hidden" || c.visibility === "collapse") return false;
    // Chromium mới giấu nội dung <details> đóng bằng content-visibility nên hộp bao vẫn có kích thước: hỏi trình duyệt.
    if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true })) return false;
    const r = R(e);
    return r.width > 0 && r.height > 0;
  };
  const ignored = (e) => (opts.ignore || []).some((s) => e.closest(s));
  const okOverlap = (e) => !!e.closest("[data-overlap-ok]");
  // Phần tử bị cắt hẳn khỏi tầm nhìn bởi tổ tiên overflow hidden/clip (không tính vùng cuộn auto/scroll: nội dung dưới nếp gấp vẫn là bố cục thật).
  const clippedAway = (e, r) => {
    for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const c = cs(a);
      if (c.overflowX === "hidden" || c.overflowX === "clip" || c.overflowY === "hidden" || c.overflowY === "clip") {
        const ar = R(a);
        if (c.overflowX !== "visible" && (r.right <= ar.left + 0.5 || r.left >= ar.right - 0.5)) return true;
        if (c.overflowY !== "visible" && (r.bottom <= ar.top + 0.5 || r.top >= ar.bottom - 0.5)) return true;
      }
    }
    return false;
  };
  const inertTree = (e) => !!e.closest("[inert],[hidden],select,option");
  // Chữ chỉ dành cho trình đọc màn hình (cắt còn 1 px): nhìn không thấy nên không tính vào bố cục.
  const srOnly = (e) => {
    for (let a = e, i = 0; a && a !== document.body && i < 4; a = a.parentElement, i++) {
      if (a === root) break;
      const c = cs(a), r0 = R(a);
      if ((c.clip && c.clip !== "auto") || (c.clipPath && c.clipPath !== "none" && /inset\(\s*50%|inset\(100%|circle\(0/.test(c.clipPath))) return true;
      if ((r0.width <= 2 || r0.height <= 2) && (c.overflowX !== "visible" || c.overflowY !== "visible")) return true;
    }
    return false;
  };
  // Vùng cuộn gần nhất (auto/scroll): phần tử ở hai vùng cuộn khác nhau chỉ đè nhau nếu phần NHÌN THẤY giao nhau.
  const scopeOf = (e) => { for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) { const c = cs(a); if (/auto|scroll/.test(c.overflowY) || /auto|scroll/.test(c.overflowX)) return a; } return null; };

  // Cắt hình chữ nhật theo các tổ tiên overflow hidden/clip: phần chữ bị cắt ("…") không nhìn thấy nên không được tính là đè/tràn.
  const clipRects = (e, rects, self) => {
    let out = rects;
    let freeX = false, freeY = false; // đã đi qua một vùng cuộn: nội dung bên trong cuộn được vào tầm nhìn nên tổ tiên bên ngoài không cắt theo trục đó
    for (let a = self ? e : e.parentElement; a && a !== document.documentElement && out.length; a = a.parentElement) {
      const c = cs(a);
      const sx = c.overflowX === "auto" || c.overflowX === "scroll", sy = c.overflowY === "auto" || c.overflowY === "scroll";
      const cx = !freeX && (c.overflowX === "hidden" || c.overflowX === "clip"), cy = !freeY && (c.overflowY === "hidden" || c.overflowY === "clip");
      if (sx) freeX = true;
      if (sy) freeY = true;
      if (!cx && !cy) continue;
      const ar = R(a);
      out = out.map((q) => ({ left: cx ? Math.max(q.left, ar.left) : q.left, right: cx ? Math.min(q.right, ar.right) : q.right, top: cy ? Math.max(q.top, ar.top) : q.top, bottom: cy ? Math.min(q.bottom, ar.bottom) : q.bottom })).filter((q) => q.right - q.left > 0.5 && q.bottom - q.top > 0.5).map((q) => ({ ...q, width: q.right - q.left, height: q.bottom - q.top }));
    }
    return out;
  };

  // ---- Danh sách phần tử nhìn thấy
  const all = Array.from(root.querySelectorAll("*")).filter((e) => !/^(SCRIPT|STYLE|LINK|META|HEAD|TITLE|NOSCRIPT|OPTION|OPTGROUP|PATH|G|DEFS|CIRCLE|LINE|RECT|POLYLINE|POLYGON|ELLIPSE|USE|CLIPPATH|MASK|LINEARGRADIENT|RADIALGRADIENT|STOP|TEXT|TSPAN|SYMBOL|FILTER|ANIMATE|TITLE)$/i.test(e.tagName) && !(e.namespaceURI === "http://www.w3.org/2000/svg" && e.tagName.toLowerCase() !== "svg"));
  const info = new Map();
  for (const e of all) {
    if (ignored(e)) continue;
    const c = cs(e);
    if (c.display === "contents") continue;
    if (!isShown(e, c)) continue;
    info.set(e, { c, r: R(e) });
  }

  // ---- (a) tràn ngang / cắt chữ
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1) push({ kind: "page-hscroll", sev: "error", at: "html", detail: "scrollWidth " + de.scrollWidth + " > cửa sổ " + vw });
  for (const [e, { c, r }] of info) {
    const ox = c.overflowX, oy = c.overflowY;
    if ((ox === "auto" || ox === "scroll") && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && !e.hasAttribute("data-hscroll-ok")) push({ kind: "hscroll-box", sev: "error", at: label(e), detail: "scrollWidth " + e.scrollWidth + " > clientWidth " + e.clientWidth });
    const clipsX = ox === "hidden" || ox === "clip", clipsY = oy === "hidden" || oy === "clip";
    if ((clipsX || clipsY) && e.tagName !== "BODY" && e.tagName !== "HTML" && e.tagName !== "SELECT" && e.tagName !== "TEXTAREA" && e.tagName !== "INPUT") {
      const ell = c.textOverflow === "ellipsis";
      const clamp = c.webkitLineClamp && c.webkitLineClamp !== "none";
      const overX = clipsX && e.scrollWidth > e.clientWidth + 1;
      const overY = clipsY && e.scrollHeight > e.clientHeight + 1;
      if (overX || overY) {
        const hasContent = (e.textContent || "").trim().length > 0 || e.querySelector("button,input,select,textarea,svg,img");
        if ((ell || clamp) && hasContent) push({ kind: "truncated", sev: "warn", at: label(e), text: snippet(e), detail: (overX ? "ngang " + e.scrollWidth + ">" + e.clientWidth : "dọc " + e.scrollHeight + ">" + e.clientHeight) });
        else if (hasContent && !e.hasAttribute("data-clip-ok") && !/(^|\s)(track|bar|fill|scrim|ring|wave|spark)/.test(typeof e.className === "string" ? e.className : "") && r.width > 20 && r.height > 8) push({ kind: "clipped", sev: "error", at: label(e), text: snippet(e), detail: (overX ? "ngang " + e.scrollWidth + ">" + e.clientWidth : "") + (overY ? " dọc " + e.scrollHeight + ">" + e.clientHeight : "") });
      }
    }
  }

  // ---- Nguyên tử: chữ, icon, điều khiển, chấm/huy hiệu
  const atoms = [];
  for (const [e, { c, r }] of info) {
    if (inertTree(e)) continue;
    if (srOnly(e)) continue;
    const tag = e.tagName;
    if (tag === "svg") {
      if (e.closest("svg") !== e) continue; // chỉ svg ngoài cùng
      if (r.width < 2 || r.height < 2) continue;
      atoms.push({ e, kind: "icon", rects: [r] });
      continue;
    }
    if (tag === "IMG" || tag === "CANVAS" || tag === "VIDEO") { atoms.push({ e, kind: "icon", rects: [r] }); continue; }
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "PROGRESS" || tag === "METER") {
      if (tag === "INPUT" && (e.type === "hidden" || e.type === "checkbox" || e.type === "radio") && (c.opacity === "0" || r.width < 3)) continue;
      atoms.push({ e, kind: "control", rects: [r] });
      continue;
    }
    // chữ trực tiếp
    const rects = [];
    for (const n of e.childNodes) {
      if (n.nodeType === 3 && /\S/.test(n.nodeValue || "")) {
        const rg = document.createRange();
        rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) if (q.width > 0.5 && q.height > 0.5) rects.push(q);
      }
    }
    if (rects.length) {
      if (c.fontSize === "0px" || c.color === "rgba(0, 0, 0, 0)") continue;
      const vis = clipRects(e, rects.map((q) => ({ left: q.left, right: q.right, top: q.top, bottom: q.bottom, width: q.width, height: q.height })), true);
      if (vis.length) atoms.push({ e, kind: "text", rects: vis });
      continue;
    }
    // hình tự dựng: chấm / huy hiệu / vạch nhỏ không con, có nền hoặc viền
    if (e.children.length === 0 && r.width <= 40 && r.height <= 40 && r.width >= 3 && r.height >= 3) {
      const bg = c.backgroundColor;
      const hasBg = bg && bg !== "transparent" && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(bg);
      const hasBorder = parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none";
      if ((hasBg || hasBorder || c.backgroundImage !== "none") && c.position !== "static") atoms.push({ e, kind: "shape", rects: [r] });
      else if ((hasBg || hasBorder) && (c.borderRadius !== "0px")) atoms.push({ e, kind: "shape", rects: [r] });
    }
  }
  for (let i = atoms.length - 1; i >= 0; i--) {
    if (atoms[i].kind === "text") continue;
    const v = clipRects(atoms[i].e, atoms[i].rects.map((q) => ({ left: q.left, right: q.right, top: q.top, bottom: q.bottom, width: q.width, height: q.height })));
    if (!v.length) atoms.splice(i, 1); else atoms[i].rects = v;
  }
  const atomOf = new Map(atoms.map((a) => [a.e, a]));
  const scopeRect = new Map();
  for (const a of atoms) { a.scope = scopeOf(a.e); if (a.scope && !scopeRect.has(a.scope)) scopeRect.set(a.scope, R(a.scope)); }
  const clipTo = (q, a) => { if (!a.scope) return q; const k = scopeRect.get(a.scope); return { left: Math.max(q.left, k.left), right: Math.min(q.right, k.right), top: Math.max(q.top, k.top), bottom: Math.min(q.bottom, k.bottom), width: 0, height: 0 }; };

  // ---- (b) giao nhau giữa các phần tử con
  const minO = opts.minOverlap || 2;
  const inter = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 ? { w, h, area: w * h } : null;
  };
  for (let i = 0; i < atoms.length; i++) {
    const A = atoms[i];
    if (okOverlap(A.e)) continue;
    for (let j = i + 1; j < atoms.length; j++) {
      const B = atoms[j];
      if (okOverlap(B.e)) continue;
      // hộp bao nhanh
      const ra = A.rects[0], rb = B.rects[0];
      if (A.kind !== "text" && B.kind !== "text" && !inter(ra, rb)) continue;
      // text trong điều khiển chính nó (nút có chữ + input con?) bỏ: input/select không có con chữ
      if (A.e.contains(B.e) && (A.e.tagName === "BUTTON" || A.e.tagName === "A" || A.e.tagName === "LABEL") && B.kind !== "icon" && B.kind !== "shape" && B.kind !== "text") continue;
      let worst = null;
      const crossScope = A.scope !== B.scope;
      for (const qa0 of A.rects) {
        for (const qb0 of B.rects) {
          const qa = crossScope ? clipTo(qa0, A) : qa0, qb = crossScope ? clipTo(qb0, B) : qb0;
          const x = inter(qa, qb);
          if (!x) continue;
          if (x.w < minO || x.h < minO) continue;
          const smaller = Math.min(qa0.width * qa0.height, qb0.width * qb0.height);
          const ratio = x.area / Math.max(1, smaller);
          const need = A.kind === "text" && B.kind === "text" ? 0.2 : 0.04;
          if (ratio >= need && (!worst || x.area > worst.area)) worst = { ...x, ratio };
        }
      }
      if (worst) {
        // Chữ trong cùng một phần tử bị tách thành nhiều nguyên tử? (không xảy ra: mỗi phần tử một nguyên tử)
        push({ kind: "overlap", sev: "error", at: label(A.e) + "  ⟷  " + label(B.e), text: A.kind + "/" + B.kind + ": «" + snippet(A.e).slice(0, 24) + "» ⟷ «" + snippet(B.e).slice(0, 24) + "»", detail: worst.w.toFixed(1) + "×" + worst.h.toFixed(1) + " px (" + Math.round(worst.ratio * 100) + "% nguyên tử nhỏ)" });
      }
    }
  }

  // ---- (d) vượt khỏi hộp cha / thẻ
  const hasChrome = (c) => (parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none") || (c.backgroundColor && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)|transparent/.test(c.backgroundColor));
  for (const [e, { c, r }] of info) {
    const p = e.parentElement;
    if (!p || !info.has(p)) continue;
    if (c.position === "absolute" || c.position === "fixed") continue;
    if (e.closest("[data-overlap-ok],[data-hscroll-ok],[data-clip-ok]")) continue;
    const pi = info.get(p);
    const pc = pi.c;
    if (pc.overflowX === "auto" || pc.overflowX === "scroll" || pc.display === "contents") continue;
    if (c.display === "inline") continue;
    if (r.right > pi.r.right + 1.5 || r.left < pi.r.left - 1.5) {
      if (atomOf.has(e) || e.children.length) push({ kind: "escapes-parent", sev: "error", at: label(e), text: snippet(e), detail: "phải " + r.right.toFixed(1) + " vs cha " + pi.r.right.toFixed(1) + ", trái " + r.left.toFixed(1) + " vs cha " + pi.r.left.toFixed(1) });
    }
  }
  for (const A of atoms) {
    if (A.e.closest("[data-overlap-ok],[data-hscroll-ok]")) continue;
    const ac = info.get(A.e).c;
    if (ac.position === "absolute" || ac.position === "fixed") continue;
    // thẻ gần nhất có viền/nền
    let card = null;
    for (let p = A.e.parentElement; p && p !== document.body; p = p.parentElement) {
      const pi = info.get(p);
      if (!pi) continue;
      if (pi.c.overflowX === "auto" || pi.c.overflowX === "scroll") break;
      if (hasChrome(pi.c) && pi.r.width > 60 && pi.r.height > 20) { card = pi; break; }
    }
    if (!card) continue;
    const rr = A.rects.reduce((m, q) => ({ left: Math.min(m.left, q.left), right: Math.max(m.right, q.right) }), { left: 1e9, right: -1e9 });
    if (rr.right > card.r.right + 1.5 || rr.left < card.r.left - 1.5) push({ kind: "overflow-card", sev: "error", at: label(A.e), text: snippet(A.e), detail: "phần tử " + rr.left.toFixed(1) + ".." + rr.right.toFixed(1) + " ngoài thẻ " + card.r.left.toFixed(1) + ".." + card.r.right.toFixed(1) });
  }

  // ---- (c) khoảng cách / thẳng hàng
  // c1: dính sát — hai nguyên tử liền hàng khoảng cách 0–2 px, không cùng một dòng chữ
  const sameLineText = (a, b) => a.kind === "text" && b.kind === "text";
  const bandOverlap = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  for (let i = 0; i < atoms.length; i++) {
    const A = atoms[i];
    if (okOverlap(A.e) || A.e.closest("[data-touch-ok]")) continue;
    const ra = A.rects[A.rects.length - 1];
    for (let j = 0; j < atoms.length; j++) {
      if (i === j) continue;
      const B = atoms[j];
      if (okOverlap(B.e) || sameLineText(A, B) || A.scope !== B.scope) continue;
      const rb = B.rects[0];
      const band = bandOverlap(ra, rb);
      if (band < Math.min(ra.height, rb.height) * 0.5) continue;
      const gap = rb.left - ra.right;
      if (gap >= -0.5 && gap < 2) {
        // cùng một phần tử chứa (icon + chữ trong nút) hay liền kề nhau đều đáng báo
        const common = (() => { let p = A.e; while (p && !p.contains(B.e)) p = p.parentElement; return p; })();
        if (!common || common === document.body) continue;
        // chữ liền chữ trong dòng văn bản (span inline) không tính; icon/hình/điều khiển dính nhau mới tính
        if (A.kind === "text" && B.kind === "text") continue;
        push({ kind: "touching", sev: "error", at: label(A.e) + "  |  " + label(B.e), text: A.kind + "/" + B.kind + ": «" + snippet(A.e).slice(0, 20) + "» | «" + snippet(B.e).slice(0, 20) + "»", detail: "khoảng cách " + gap.toFixed(1) + " px" });
      }
    }
  }
  // c1b: hai nút/chip/ô chọn liền hàng có HỘP dính nhau (khoảng cách < 2 px), trừ nhóm nút liền có chủ ý (.seg, tablist, radiogroup, data-touch-ok)
  const boxy = Array.from(info.keys()).filter((e) => (/^(BUTTON|SELECT)$/.test(e.tagName) || /^(button|tab|switch)$/.test(e.getAttribute("role") || "") || /(^|\s)(ai-chip|badge|chip)(\s|$)/.test(typeof e.className === "string" ? e.className : "")) && !e.closest("[data-touch-ok],.seg,.ai-seg,[role=tablist],[role=radiogroup]"));
  for (let i = 0; i < boxy.length; i++) {
    for (let j = i + 1; j < boxy.length; j++) {
      const A = boxy[i], B = boxy[j];
      if (A.contains(B) || B.contains(A)) continue;
      const ra = info.get(A).r, rb = info.get(B).r;
      if (bandOverlap(ra, rb) < Math.min(ra.height, rb.height) * 0.5) continue;
      const gap = rb.left >= ra.right - 0.5 ? rb.left - ra.right : ra.left >= rb.right - 0.5 ? ra.left - rb.right : null;
      if (gap !== null && gap >= -0.5 && gap < 2) push({ kind: "touching", sev: "error", at: label(A) + "  |  " + label(B), text: "hộp: «" + snippet(A).slice(0, 20) + "» | «" + snippet(B).slice(0, 20) + "»", detail: "khoảng cách giữa hai hộp " + gap.toFixed(1) + " px" });
    }
  }
  // c2: hàng flex
  for (const [e, { c, r }] of info) {
    if (c.display !== "flex" && c.display !== "inline-flex") continue;
    if (c.flexDirection !== "row" && c.flexDirection !== "row-reverse") continue;
    const kids = Array.from(e.children).filter((k) => info.has(k) && info.get(k).c.position !== "absolute" && info.get(k).c.position !== "fixed");
    if (kids.length < 2) continue;
    const rs = kids.map((k) => info.get(k).r).sort((a, b) => a.left - b.left);
    // cùng một dòng?
    const first = rs[0];
    const oneLine = rs.every((q) => bandOverlap(first, q) > Math.min(first.height, q.height) * 0.4);
    if (!oneLine) continue;
    const gaps = [];
    for (let i = 0; i + 1 < rs.length; i++) gaps.push(rs[i + 1].left - rs[i].right);
    const jc = c.justifyContent;
    const spaced = /space|center|end|right/.test(jc);
    // Hàng đã lấp đầy chiều ngang của cha và có một khoảng lớn gấp ≥ 3 các khoảng còn lại: đó là đẩy-sang-phải có chủ ý (margin-left: auto), không phải lỗi.
    const lastR = rs[rs.length - 1].right;
    const filled = lastR >= r.right - parseFloat(c.paddingRight || "0") - parseFloat(c.borderRightWidth || "0") - 2;
    const pushed = filled && gaps.length > 0 && Math.max(...gaps) >= 3 * Math.max(8, ...gaps.filter((g) => g !== Math.max(...gaps)));
    if (kids.length >= 3 && !spaced && !pushed && !e.closest("[data-gap-ok]")) {
      const mx = Math.max(...gaps), mn = Math.min(...gaps);
      if (mx - mn > 6) push({ kind: "uneven-gap", sev: "error", at: label(e), text: snippet(e), detail: "khoảng cách giữa các con: " + gaps.map((g) => g.toFixed(0)).join(", ") + " px" });
    }
    if (!spaced && !pushed && !e.closest("[data-gap-ok]")) {
      const colGap = parseFloat(c.columnGap) || 0;
      const mx = Math.max(...gaps);
      if (mx > Math.max(96, colGap * 5 + 48)) push({ kind: "wide-gap", sev: "warn", at: label(e), text: snippet(e), detail: "khoảng trống " + mx.toFixed(0) + " px giữa hai con liền kề (gap=" + colGap + ")" });
    }
  }
  // c3: hàng `.row` cùng thẻ: lề trái tiêu đề, lề phải điều khiển
  const cards = new Set();
  for (const [e] of info) if (e.classList && e.classList.contains("row") && e.parentElement) cards.add(e.parentElement);
  for (const card of cards) {
    const rows = Array.from(card.children).filter((k) => k.classList.contains("row") && info.has(k));
    if (rows.length < 2) continue;
    const lefts = [], rights = [];
    for (const row of rows) {
      const rr = info.get(row).r;
      const ats = atoms.filter((a) => row.contains(a.e));
      if (!ats.length) continue;
      lefts.push(Math.min(...ats.map((a) => Math.min(...a.rects.map((q) => q.left)))) - rr.left);
    }
    if (lefts.length >= 2 && Math.max(...lefts) - Math.min(...lefts) > 1.5) push({ kind: "row-misaligned", sev: "error", at: label(card), detail: "lề trái nội dung các hàng lệch: " + lefts.map((x) => x.toFixed(1)).join(", ") });
  }
  // c4: khoảng cách dọc giữa các khối con liền kề
  for (const [e, { c }] of info) {
    if (c.display !== "block" && c.display !== "flex" && c.display !== "grid") continue;
    if (c.display === "flex" && c.flexDirection.startsWith("row")) continue;
    if (c.display === "grid") continue;
    const kids = Array.from(e.children).filter((k) => info.has(k) && ["static", "relative", "sticky"].includes(info.get(k).c.position) && info.get(k).r.height > 0);
    if (kids.length < 3) continue;
    const gaps = [];
    for (let i = 0; i + 1 < kids.length; i++) gaps.push(info.get(kids[i + 1]).r.top - info.get(kids[i]).r.bottom);
    const big = Math.max(...gaps);
    if (big > 96 && !e.closest("[data-gap-ok]")) push({ kind: "v-gap", sev: "warn", at: label(e), detail: "khoảng trống dọc lớn nhất " + big.toFixed(0) + " px; các khoảng: " + gaps.map((g) => g.toFixed(0)).join(",").slice(0, 80) });
  }
  // c5: vùng bấm quá nhỏ
  for (const [e, { r }] of info) {
    if (!/^(BUTTON|A|SELECT)$/.test(e.tagName) && e.getAttribute("role") !== "button" && e.getAttribute("role") !== "switch") continue;
    // phần tử có ::before/::after tuyệt đối mở rộng vùng bấm thì không tính là nhỏ
    const ext = ["::after", "::before"].some((ps) => { const c = getComputedStyle(e, ps); return c.content !== "none" && c.position === "absolute"; });
    if (ext || e.closest("[data-touch-ok]")) continue;
    if (r.width < 16 || r.height < 16) push({ kind: "tiny-hit", sev: "warn", at: label(e), text: snippet(e), detail: r.width.toFixed(0) + "×" + r.height.toFixed(0) });
  }

  // ---- chữ giữ chỗ
  const body = (root.innerText || "");
  const ph = body.match(/(s[ắa]p c[óo]|coming soon|\bTODO\b|\bTBD\b|lorem ipsum|đang phát triển|under construction|not implemented|chưa hỗ trợ trên)/i);
  if (ph) push({ kind: "placeholder-text", sev: "warn", at: rootSel, text: ph[0], detail: "chữ giữ chỗ còn trong giao diện" });
  if (atoms.length < 3) push({ kind: "empty-page", sev: "error", at: rootSel, detail: "chỉ " + atoms.length + " nguyên tử nhìn thấy" });

  return { findings: out, atoms: atoms.length, vw, vh: window.innerHeight, docW: de.scrollWidth, docH: de.scrollHeight };
}
